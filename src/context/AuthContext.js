"use client";

/**
 * AuthContext — JWT Authentication Provider
 *
 * Manages login/logout state with localStorage persistence and an eight-hour
 * fixed session lifetime.
 */

import { createContext, useContext, useState, useEffect, useCallback } from "react";
import { loginTeacher, logoutTeacher } from "@/lib/api";
import { clearActiveClass, getActiveClass, setActiveClass } from "@/lib/activeClass";

const AuthContext = createContext(undefined);

const STORAGE_KEY = "swais_faculty_auth";
const TOKEN_KEY = "swais_faculty_token";
const SESSION_EXPIRY_KEY = "swais_faculty_session_expires_at";
const SESSION_DURATION_MS = 8 * 60 * 60 * 1000;

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [sessionExpiresAt, setSessionExpiresAt] = useState(null);
  // Read in the effect below, not during render: localStorage does not exist on
  // the server, and reading it inline would render one value on the server and
  // another on the client.
  const [activeClassId, setActiveClassId] = useState(null);

  const clearSession = useCallback(() => {
    setUser(null);
    setError(null);
    setSessionExpiresAt(null);
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(SESSION_EXPIRY_KEY);
    clearActiveClass();
    setActiveClassId(null);
  }, []);

  useEffect(() => {
    async function restoreSession() {
      try {
        setActiveClassId(getActiveClass());

        // 1. Check URL for ?token= param (the login app redirects here with token)
        const params = new URLSearchParams(window.location.search);
        const urlToken = params.get("token");
        if (urlToken) {
          localStorage.setItem(TOKEN_KEY, urlToken);
          localStorage.setItem(
            SESSION_EXPIRY_KEY,
            String(Date.now() + SESSION_DURATION_MS)
          );
          // Clean token from URL without triggering a navigation
          const clean = window.location.pathname;
          window.history.replaceState({}, "", clean);
        }

        const token = localStorage.getItem(TOKEN_KEY);
        if (!token) {
          localStorage.removeItem(STORAGE_KEY);
          localStorage.removeItem(SESSION_EXPIRY_KEY);
          return;
        }

        // Existing sessions without an expiry predate this feature. Start their
        // eight-hour window on first load, then preserve it across reloads.
        const storedExpiry = localStorage.getItem(SESSION_EXPIRY_KEY);
        const expiresAt =
          storedExpiry === null
            ? Date.now() + SESSION_DURATION_MS
            : Number(storedExpiry);
        if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
          clearSession();
          return;
        }
        localStorage.setItem(SESSION_EXPIRY_KEY, String(expiresAt));
        setSessionExpiresAt(expiresAt);

        // 2. Show the cached profile straight away so the header does not flash
        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored) {
          setUser(JSON.parse(stored));
          setIsLoading(false);
        }

        // 3. Then refresh it from /api/v1/auth/me. This is not just for sessions
        //    with no cached profile: the profile carries the class list and the
        //    headcount for the selected class, both of which a cached copy can
        //    have stale — a teacher whose classes changed, or a cache written
        //    before the class selector existed.
        const { fetchMe } = await import("@/lib/api");
        const profile = await fetchMe();
        if (profile) {
          setUser(profile);
          localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
          // fetchMe drops a selection the teacher has lost access to, so read
          // it back rather than trusting what we had a moment ago.
          setActiveClassId(getActiveClass());
        }
      } catch {
        clearSession();
      } finally {
        setIsLoading(false);
      }
    }

    restoreSession();
  }, [clearSession]);

  useEffect(() => {
    if (!sessionExpiresAt) return undefined;

    let timeoutId;
    const enforceExpiry = () => {
      const remaining = sessionExpiresAt - Date.now();
      if (remaining > 0) {
        window.clearTimeout(timeoutId);
        timeoutId = window.setTimeout(enforceExpiry, remaining);
        return;
      }

      // Start server logout while the token is still available, then clear the
      // local session immediately so the dashboard guard redirects to sign-in.
      void logoutTeacher();
      clearSession();
    };
    const checkOnReturn = () => {
      if (document.visibilityState === "visible") enforceExpiry();
    };

    enforceExpiry();
    window.addEventListener("focus", enforceExpiry);
    document.addEventListener("visibilitychange", checkOnReturn);

    return () => {
      window.clearTimeout(timeoutId);
      window.removeEventListener("focus", enforceExpiry);
      document.removeEventListener("visibilitychange", checkOnReturn);
    };
  }, [clearSession, sessionExpiresAt]);

  /** Log in with email and password. */
  const login = useCallback(async (email, password) => {
    setIsLoading(true);
    setError(null);

    try {
      const result = await loginTeacher(email, password);

      if (result.success) {
        const expiresAt = Date.now() + SESSION_DURATION_MS;
        localStorage.setItem(SESSION_EXPIRY_KEY, String(expiresAt));
        setSessionExpiresAt(expiresAt);
        setUser(result.user);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(result.user));
        return { success: true };
      } else {
        setError(result.error);
        return { success: false, error: result.error };
      }
    } catch (err) {
      const errorMsg = "An unexpected error occurred. Please try again.";
      setError(errorMsg);
      return { success: false, error: errorMsg };
    } finally {
      setIsLoading(false);
    }
  }, []);

  /**
   * Log out the current user — calls backend then clears local state.
   */
  const logout = useCallback(async () => {
    await logoutTeacher(); // clears TOKEN_KEY from localStorage
    clearSession();
  }, [clearSession]);

  const clearError = useCallback(() => setError(null), []);

  /**
   * Switch the class the teacher is working in.
   *
   * Every page fetches its own data in a mount effect, and the class is read
   * from storage at request time. This used to call window.location.reload()
   * to make every page agree on the new class, which worked but threw away
   * whatever was on screen — half-entered marks, an unsent note, a part-filled
   * assignment — with no warning, and re-ran auth and the bundle each time.
   *
   * activeClassId is now a dependency of the pages' load effects instead, so
   * changing class re-fetches the data and nothing else.
   */
  const switchClass = useCallback((classId) => {
    if (getActiveClass() === Number(classId)) return;
    setActiveClass(classId);
    setActiveClassId(Number(classId));
  }, []);

  // Nothing stored means the primary class, which is what the backend uses
  // when no class_id is sent.
  const resolvedClassId =
    activeClassId ??
    (user?.classes ?? []).find((c) => c.is_primary)?.class_id ??
    null;

  /**
   * The selected class itself, not just its id — it carries the sections and
   * subjects the teacher takes in *that* class.
   *
   * Without this, screens fell back to user.subject and user.class, which are
   * the teacher's primary assignment and never change. A teacher taking
   * Science in 9-B and Social Studies in 8 saw "Science" after switching to 8,
   * and marks entry saved against it — the marks went into the database under
   * the wrong subject.
   */
  const activeClass =
    (user?.classes ?? []).find((c) => c.class_id === resolvedClassId) ?? null;

  const value = {
    user,
    isAuthenticated: !!user,
    isLoading,
    error,
    login,
    logout,
    clearError,
    classes: user?.classes ?? [],
    activeClassId: resolvedClassId,
    activeClass,
    switchClass,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/**
 * Hook to access auth context.
 * Must be used within an AuthProvider.
 */
export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
