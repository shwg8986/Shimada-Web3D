// Import the functions you need from the SDKs you need
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
};

// アクセス解析は表示に必須ではないため、画面の読み込みが終わってから取得する。
// 静的importにすると、gstaticに繋がりにくい環境でサイト全体の起動が止まってしまう。
async function startAnalytics() {
  try {
    const [{ initializeApp }, { getAnalytics }] = await Promise.all([
      import(
        /* @vite-ignore */ "https://www.gstatic.com/firebasejs/10.12.1/firebase-app.js"
      ),
      import(
        /* @vite-ignore */ "https://www.gstatic.com/firebasejs/10.12.1/firebase-analytics.js"
      ),
    ]);
    getAnalytics(initializeApp(firebaseConfig));
  } catch (error) {
    console.warn("アクセス解析を開始できませんでした:", error);
  }
}

if (document.readyState === "complete") {
  startAnalytics();
} else {
  window.addEventListener("load", startAnalytics, { once: true });
}
