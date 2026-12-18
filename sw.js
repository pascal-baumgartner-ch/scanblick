// SPDX-License-Identifier: AGPL-3.0-or-later
// Bis Version 5.0 lag die App direkt hier. Dieser Platzhalter entfernt den alten Offline-Speicher
// dieser Adresse, damit hier die Website erscheint. Die App liegt jetzt unter app/.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.registration.unregister().then(() => self.clients.matchAll()).then(cs => cs.forEach(c => c.navigate(c.url)))));
