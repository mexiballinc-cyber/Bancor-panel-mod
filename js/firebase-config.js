// js/firebase-config.js
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyAQLhPR96PoRW33iLkt1Xc37zL2JTeX3ew",
  authDomain: "bancor-73010.firebaseapp.com",
  projectId: "bancor-73010",
  storageBucket: "bancor-73010.firebasestorage.app",
  messagingSenderId: "947968889958",
  appId: "1:947968889958:web:aa167a3df3e02fb8c5c9a7"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
