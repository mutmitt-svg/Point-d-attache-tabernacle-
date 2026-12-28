import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import {
  EmailAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  type User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  DEFAULT_CHURCH_ID,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './firebase';
import { isValidUsername, usernameToAuthId } from './username';
import { ChurchOnboarding } from '../components/ChurchOnboarding';
import { LoadingScreen } from '../components/LoadingScreen';
import type { AppRole, Profile } from './types';

interface AuthState {
  loading: boolean;
  authReady: boolean;
  user: User | null;
  email: string | null;
  profile: Profile | null;
  profileError: string | null;
  isPasswordUser: boolean;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthState>({
  loading: true,
  authReady: false,
  user: null,
  email: null,
  profile: null,
  profileError: null,
  isPasswordUser: false,
  refreshProfile: async () => {},
});

function hasPasswordProvider(user: User | null): boolean {
  return !!user && user.providerData.some((p) => p.providerId === 'password');
}

async function ensureBootstrappedProfile(user: User): Promise<Profile | null> {
  const isBootstrappedAdmin = !!user.emailVerified && user.email === BOOTSTRAPPED_ADMIN_EMAIL;
  const profileRef = doc(db, 'profiles', user.uid);
  let snap;
  try {
    snap = await getDoc(profileRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `profiles/${user.uid}`);
  }

  if (snap.exists()) {
    const d = snap.data();
    const churchId = String(d.church_id || DEFAULT_CHURCH_ID);
    if (isBootstrappedAdmin && churchId === DEFAULT_CHURCH_ID) {
      try {
        const churchRef = doc(db, 'churches', DEFAULT_CHURCH_ID);
        const churchSnap = await getDoc(churchRef);
        if (!churchSnap.exists()) {
          await setDoc(churchRef, {
            name: 'Mon église',
            currency: 'USD',
            created_at: serverTimestamp(),
          });
        }
        const settingsRef = doc(db, 'churches', DEFAULT_CHURCH_ID, 'settings', 'general');
        const settingsSnap = await getDoc(settingsRef);
        if (!settingsSnap.exists()) {
          await setDoc(settingsRef, {
            church_id: DEFAULT_CHURCH_ID,
            require_payment_validation: false,
            allow_overpayment_default: false,
            gps_enabled: false,
            updated_at: serverTimestamp(),
          });
        }
      } catch (err) {
        console.warn('Initial main church check warning:', err);
      }
    }
    return {
      id: snap.id,
      church_id: churchId,
      full_name: String(d.full_name || user.displayName || 'Utilisateur'),
      username: (d.username as string | null) ?? null,
      role: (d.role as AppRole) || 'member',
      member_id: (d.member_id as string | null) ?? null,
      active: !!d.active,
    };
  }

  // Seul l'administrateur initial de l'église historique ('main') s'auto-initialise sur 'main'.
  // Tout autre premier compte Google crée sa propre église indépendante via ChurchOnboarding.
  if (!isBootstrappedAdmin) {
    return null;
  }

  const churchRef = doc(db, 'churches', DEFAULT_CHURCH_ID);
  const churchSnap = await getDoc(churchRef);
  if (!churchSnap.exists()) {
    await setDoc(churchRef, {
      name: 'Mon église',
      currency: 'USD',
      created_at: serverTimestamp(),
    });
  }
  const settingsRef = doc(db, 'churches', DEFAULT_CHURCH_ID, 'settings', 'general');
  const settingsSnap = await getDoc(settingsRef);
  if (!settingsSnap.exists()) {
    await setDoc(settingsRef, {
      church_id: DEFAULT_CHURCH_ID,
      require_payment_validation: false,
      allow_overpayment_default: false,
      gps_enabled: false,
      updated_at: serverTimestamp(),
    });
  }

  const fullName = (user.displayName || user.email?.split('@')[0] || 'Utilisateur').slice(0, 120);
  try {
    await setDoc(profileRef, {
      id: user.uid,
      church_id: DEFAULT_CHURCH_ID,
      full_name: fullName,
      role: 'super_admin',
      member_id: null,
      active: true,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `profiles/${user.uid}`);
  }
  return {
    id: user.uid,
    church_id: DEFAULT_CHURCH_ID,
    full_name: fullName,
    username: null,
    role: 'super_admin',
    member_id: null,
    active: true,
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Omit<AuthState, 'refreshProfile'>>({
    loading: true,
    authReady: false,
    user: null,
    email: null,
    profile: null,
    profileError: null,
    isPasswordUser: false,
  });

  const loadForUser = async (user: User | null): Promise<Omit<AuthState, 'refreshProfile'>> => {
    if (!user) {
      return {
        loading: false,
        authReady: true,
        user: null,
        email: null,
        profile: null,
        profileError: null,
        isPasswordUser: false,
      };
    }
    try {
      const profile = await ensureBootstrappedProfile(user);
      return {
        loading: false,
        authReady: true,
        user,
        email: user.email ?? null,
        profile,
        profileError: null,
        isPasswordUser: hasPasswordProvider(user),
      };
    } catch (err) {
      console.error(err);
      return {
        loading: false,
        authReady: true,
        user,
        email: user.email ?? null,
        profile: null,
        profileError: 'Impossible de vérifier votre profil pour le moment. Vérifiez votre connexion Internet.',
        isPasswordUser: hasPasswordProvider(user),
      };
    }
  };

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      const next = await loadForUser(user);
      if (active) setState(next);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const refreshProfile = async () => {
    const next = await loadForUser(auth.currentUser);
    setState(next);
  };

  return <AuthContext.Provider value={{ ...state, refreshProfile }}>{children}</AuthContext.Provider>;
}

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function signInWithUsername(username: string, password: string) {
  if (!isValidUsername(username)) {
    throw new Error("Nom d'utilisateur invalide (3 à 32 caractères : lettres, chiffres, point, tiret).");
  }
  return signInWithEmailAndPassword(auth, usernameToAuthId(username), password);
}

export async function changeOwnPassword(currentPassword: string, newPassword: string) {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('Aucun compte connecté.');
  }
  if (!hasPasswordProvider(user)) {
    throw new Error('La modification du mot de passe concerne uniquement les comptes par nom d\'utilisateur.');
  }
  if (newPassword.length < 6) {
    throw new Error('Le nouveau mot de passe doit contenir au moins 6 caractères.');
  }
  const credential = EmailAuthProvider.credential(user.email, currentPassword);
  await reauthenticateWithCredential(user, credential);
  await updatePassword(user, newPassword);
}

export async function signOutUser() {
  return signOut(auth);
}

export function useAuth() {
  return useContext(AuthContext);
}

/** Rôles considérés "encadrement financier" (visibilité globale des encaissements). */
export const FINANCE_ROLES: AppRole[] = ['super_admin', 'admin', 'treasurer'];

export function useHasRole(...roles: AppRole[]) {
  const { profile } = useAuth();
  return !!profile && profile.active && roles.includes(profile.role);
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { loading, user, profile, profileError, isPasswordUser, refreshProfile } = useAuth();
  const location = useLocation();
  if (loading) return <LoadingScreen />;
  if (!user) return <Navigate to="/login" state={{ from: location }} replace />;
  if (profileError) {
    return (
      <div className="auth-screen">
        <div className="auth-card">
          <h2>Impossible de charger votre profil</h2>
          <p>{profileError}</p>
          <button className="primary" onClick={() => void refreshProfile()}>
            Réessayer
          </button>
          <button type="button" className="ghost-btn" onClick={() => void signOutUser()}>
            Déconnexion
          </button>
        </div>
      </div>
    );
  }
  if (!profile) {
    if (!isPasswordUser && user.emailVerified) {
      return (
        <ChurchOnboarding
          defaultFullName={user.displayName || user.email?.split('@')[0] || ''}
          email={user.email ?? null}
          onCreated={refreshProfile}
          onSignOut={signOutUser}
        />
      );
    }
    return (
      <div className="auth-screen">
        <div className="auth-card">
          <h2>Profil introuvable</h2>
          <p>Ce compte n'a pas été activé par le super administrateur de votre église.</p>
          <button className="primary" onClick={() => signOutUser()}>
            Retour à la connexion
          </button>
        </div>
      </div>
    );
  }
  if (!profile.active) {
    return (
      <div className="auth-screen">
        <div className="auth-card">
          <h2>Compte désactivé</h2>
          <p>Votre accès a été désactivé par l'administrateur.</p>
          <button className="primary" onClick={() => signOutUser()}>
            Déconnexion
          </button>
        </div>
      </div>
    );
  }
  return <>{children}</>;
}

export function RequireRole({ roles, children }: { roles: AppRole[]; children: ReactNode }) {
  const { loading, profile } = useAuth();
  if (loading) return <LoadingScreen />;
  if (!profile || !roles.includes(profile.role)) {
    return (
      <div className="panel">
        <h2>Accès restreint</h2>
        <p>Votre rôle ({profile?.role ?? 'inconnu'}) ne permet pas d'accéder à ce module.</p>
      </div>
    );
  }
  return <>{children}</>;
}
