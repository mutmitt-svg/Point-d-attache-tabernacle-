export function getDefaultDeaconNeighborhood(churchId: string, userId: string): string {
  try {
    return localStorage.getItem(`ec:deacon-neighborhood:${churchId}:${userId}`) || '';
  } catch {
    return '';
  }
}

export function setDefaultDeaconNeighborhood(churchId: string, userId: string, neighborhoodId: string) {
  try {
    const key = `ec:deacon-neighborhood:${churchId}:${userId}`;
    if (neighborhoodId) localStorage.setItem(key, neighborhoodId);
    else localStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}
