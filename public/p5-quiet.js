// Before p5 loads: p5 fetches its error-message translations from its CDN unless it finds a copy saved
// in this browser. An empty copy keeps it from reaching out (its messages stay in English).
try { const k = navigator.language + "-2.4.0"; if (!localStorage.getItem(k)) localStorage.setItem(k, "{}"); } catch {}
