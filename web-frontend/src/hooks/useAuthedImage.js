import { useState, useEffect } from "react";

/**
 * Fetches an image URL that requires authentication (Bearer token from localStorage).
 * Returns an object URL that is revoked on unmount.
 *
 * @param {string|null} url - The authenticated image URL to fetch
 * @returns {{ src: string|null, error: Error|null, loading: boolean }}
 */
export function useAuthedImage(url) {
  const [src, setSrc] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!url) {
      setSrc(null);
      setError(null);
      return;
    }

    let objectUrl = null;
    let cancelled = false;

    setLoading(true);
    setError(null);

    const token = localStorage.getItem("token");
    const headers = token ? { Authorization: `Bearer ${token}` } : {};

    fetch(url, { headers })
      .then((res) => {
        if (!res.ok) {
          throw new Error(`Failed to fetch image: ${res.status}`);
        }
        return res.blob();
      })
      .then((blob) => {
        if (!cancelled) {
          objectUrl = URL.createObjectURL(blob);
          setSrc(objectUrl);
          setLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [url]);

  return { src, error, loading };
}

export default useAuthedImage;
