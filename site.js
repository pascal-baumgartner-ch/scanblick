// SPDX-License-Identifier: AGPL-3.0-or-later
// Vom Home-Bildschirm gestartet (alte Verknüpfung): direkt in die App
if (navigator.standalone || matchMedia('(display-mode: standalone)').matches) location.replace('app/');
addEventListener('DOMContentLoaded', () => {
// Vorher-nachher: Beispiel umschalten
const ex = { gefaltet: ['Foto eines gefalteten Briefs, schräg auf einem Holztisch', 'Dieselbe Seite als gerades Schwarzweiss-PDF'], gewoelbt: ['Foto eines gewölbten, gewellten Briefs', 'Dieselbe Seite als gerades Schwarzweiss-PDF'] };
document.querySelectorAll('[data-ex]').forEach(b => b.onclick = () => {
  const k = b.dataset.ex; document.querySelectorAll('[data-ex]').forEach(x => x.setAttribute('aria-selected', x === b));
  const a = document.getElementById('exA'), c = document.getElementById('exB'); a.src = `img/${k}-vorher.jpg`; c.src = `img/${k}-nachher.jpg`; a.alt = ex[k][0]; c.alt = ex[k][1];
});
// Verknüpfung aus Version 1 bis 5: alten Offline-Speicher an dieser Adresse entfernen
if ('serviceWorker' in navigator) navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => { if (!r.scope.endsWith('/app/')) r.unregister(); })).catch(() => {});
});
