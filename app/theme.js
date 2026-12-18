// SPDX-License-Identifier: AGPL-3.0-or-later
// Erscheinungsbild vor dem Zeichnen setzen, damit nichts aufblitzt
(() => { let t = 'auto'; try { t = localStorage.getItem('scanner-theme') || 'auto'; } catch { } if (t !== 'auto') document.documentElement.dataset.theme = t; })();
