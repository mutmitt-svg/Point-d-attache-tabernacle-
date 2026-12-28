import { getDownloadURL, ref, uploadBytes, uploadString } from 'firebase/storage';
import { auth, storage } from './firebase';

/**
 * Envoie une signature ou preuve vers Firebase Storage sous le dossier de
 * l'utilisateur connecté. Si Firebase Storage n'est pas encore activé sur le
 * projet, retourne null afin de ne pas bloquer l'enregistrement du paiement.
 */
export async function uploadDataUrl(
  bucket: 'signatures' | 'payment-proofs' | 'member-photos',
  dataUrl: string,
  filename: string,
): Promise<string | null> {
  const uid = auth.currentUser?.uid ?? 'anonymous';
  const path = `${bucket}/${uid}/${Date.now()}-${filename}`;
  try {
    await uploadString(ref(storage, path), dataUrl, 'data_url');
    return path;
  } catch (err) {
    console.warn('Upload Firebase Storage ignoré :', err);
    return null;
  }
}

export async function uploadFile(
  bucket: 'signatures' | 'payment-proofs' | 'member-photos',
  file: File,
): Promise<string | null> {
  const uid = auth.currentUser?.uid ?? 'anonymous';
  const path = `${bucket}/${uid}/${Date.now()}-${file.name}`;
  try {
    await uploadBytes(ref(storage, path), file, { contentType: file.type });
    return path;
  } catch (err) {
    console.warn('Upload Firebase Storage ignoré :', err);
    return null;
  }
}

export async function getStorageUrl(path: string | null | undefined): Promise<string | null> {
  if (!path) return null;
  if (path.startsWith('http://') || path.startsWith('https://') || path.startsWith('data:')) {
    return path;
  }
  try {
    return await getDownloadURL(ref(storage, path));
  } catch {
    return null;
  }
}

