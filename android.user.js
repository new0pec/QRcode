// ==UserScript==
// @name         QR autocarro (Android)
// @namespace    https://new0pec.github.io/QRcode/
// @version      1.0.0
// @description  Preenche o voo escolhido nas Chegadas, abre o código QR e escolhe "Passageiros"
// @match        https://busdriverlis.ana.pt/pt/bus-driver/search*
// @match        https://busdriverlis.ana.pt/pt/bus-driver/flight*
// @run-at       document-idle
// @grant        none
// @sandbox      DOM
// @inject-into  content
// @noframes
// ==/UserScript==

(function () {
  'use strict';

  // Repete de 200 em 200 ms, até 20 s, enquanto step() não devolver true
  function until(step) {
    let tries = 0;
    const timer = setInterval(() => { if (step() || ++tries >= 100) clearInterval(timer); }, 200);
  }

  // 1) Formulário: o voo vem no fim do endereço (#voo=VOO|MATRÍCULA|ORIGEM), posto pela página das Chegadas
  function fillSearch() {
    const found = /^#voo=(.+)$/.exec(location.hash);
    if (!found) return;
    let parts;
    try { parts = decodeURIComponent(found[1]).split('|').map(s => s.trim().toUpperCase()); } catch { return; }
    const field = hint => [...document.querySelectorAll('input')].find(e => (e.placeholder || '').toUpperCase().includes(hint));
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    let filled = false;

    until(() => {
      if (!filled) {
        const fields = ['TP2735', '123ABC', 'LGW'].map(field);
        if (!fields.every(Boolean)) return false;
        fields.forEach((el, i) => {
          el.focus();
          setValue.call(el, parts[i] || '');
          ['input', 'keyup', 'change', 'blur'].forEach(type => el.dispatchEvent(new Event(type, { bubbles: true })));
        });
        filled = true;
        // Tira o voo do endereço para não voltar a enviar ao recarregar ou ao andar para trás
        history.replaceState(history.state, '', location.pathname + location.search);
        return parts.length !== 3 || !parts.every(Boolean); // falta um dado: fica por completar à mão
      }
      const open = [...document.querySelectorAll('button,a,[role=button]')].find(b => /abrir qr/i.test(b.textContent));
      if (!open || open.disabled || open.getAttribute('aria-disabled') === 'true') return false;
      open.click();
      return true;
    });
  }

  // 2) Página do voo: escolhe "Passageiros"
  function pickPassengers() {
    const text = e => (e.innerText || e.value || '').trim();
    const match = e => /passag/i.test(text(e) + ' ' + (e.getAttribute('aria-label') || '') + ' ' + (e.title || ''));

    until(() => {
      const label = [...document.querySelectorAll('*')]
        .filter(e => match(e) && text(e).length < 60)
        .sort((a, b) => text(a).length - text(b).length)[0];
      const btn = label && (label.closest('button,a,[role=button],[role=tab]') || label);
      if (!btn || btn.disabled) return false;
      // Sem "view: window": no Firefox dá erro dentro das extensões
      ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(type =>
        btn.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true })));
      return true;
    });
  }

  if (location.pathname.includes('/bus-driver/flight')) pickPassengers();
  else fillSearch();
})();
