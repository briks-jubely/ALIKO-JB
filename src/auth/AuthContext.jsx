import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db } from '../lib/firebase.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => onAuthStateChanged(auth, async (nextUser) => {
    setLoading(true);
    setUser(nextUser);
    if (!nextUser) {
      setProfile(null);
      setLoading(false);
      return;
    }
    try {
      const snapshot = await getDoc(doc(db, 'users', nextUser.uid));
      setProfile(snapshot.exists() ? snapshot.data() : null);
    } catch (error) {
      console.error('Unable to load user profile:', error);
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }), []);

  async function register({ name, email, password }) {
    const credential = await createUserWithEmailAndPassword(auth, email, password);
    await updateProfile(credential.user, { displayName: name });
    const newProfile = {
      name,
      email: credential.user.email,
      role: 'user',
      academyAccess: true,
      createdAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'users', credential.user.uid), newProfile);
    setProfile(newProfile);
    return credential.user;
  }

  async function login({ email, password }) {
    const credential = await signInWithEmailAndPassword(auth, email, password);
    const snapshot = await getDoc(doc(db, 'users', credential.user.uid));
    const loadedProfile = snapshot.exists() ? snapshot.data() : null;
    setUser(credential.user);
    setProfile(loadedProfile);
    return credential.user;
  }

  async function logout() {
    await signOut(auth);
    setUser(null);
    setProfile(null);
  }

  const value = useMemo(() => ({
    user,
    profile,
    loading,
    isAdmin: profile?.role === 'admin',
    register,
    login,
    logout,
  }), [user, profile, loading]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
