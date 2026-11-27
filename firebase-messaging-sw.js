/* Service worker: recebe os lembretes push (Firebase Cloud Messaging) e abre o app ao tocar. */
importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js","https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js");
firebase.initializeApp({apiKey:"AIzaSyAxMZ6maW4VX9mXDWLnbVz2W9cLckclxT0",authDomain:"desafio-em-dupla.firebaseapp.com",projectId:"desafio-em-dupla",storageBucket:"desafio-em-dupla.firebasestorage.app",messagingSenderId:"934520468408",appId:"1:934520468408:web:abd7d046bd11238a09554d"});
firebase.messaging();
self.addEventListener("notificationclick",e=>{
  const d=e.notification.data||{};
  if(!d.local)return; // avisos do push são abertos pelo próprio Firebase
  e.notification.close();
  e.waitUntil(clients.matchAll({type:"window",includeUncontrolled:true}).then(ws=>{for(const w of ws){if("focus" in w)return w.focus();}return clients.openWindow(d.url||"./");}));
});
self.addEventListener("install",()=>self.skipWaiting());
self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));
