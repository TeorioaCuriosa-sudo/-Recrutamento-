/* Grupo TeoriaCuriosa — Recrutamento
   Dropdowns das vagas, formulário de candidatura e envio para o Google Drive (Apps Script). */
(() => {
  'use strict';

  const CFG = Object.assign(
    { SCRIPT_URL: '', PRIVACY_URL: '#', CONSENT_VERSION: 'v1', MAX_CV_MB: 5 },
    window.RECRUTAMENTO_CONFIG || {}
  );
  // Enquanto o URL do Apps Script não estiver configurado, a página corre em modo de demonstração (não envia nada).
  const DEMO = !/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/.test(CFG.SCRIPT_URL);
  if (DEMO) console.warn('[Recrutamento] SCRIPT_URL não configurado: modo de demonstração (nada é enviado).');

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pageLoadedAt = Date.now();

  /* ------------------------------------------------------------------
     1. Dropdowns das vagas
     ------------------------------------------------------------------ */
  const vagas = $$('.vaga');

  function setOpen(item, open, { updateHash = true } = {}) {
    const btn = $('.vaga__toggle', item);
    const panel = $('.vaga__panel', item);
    btn.setAttribute('aria-expanded', String(open));
    item.classList.toggle('is-open', open);
    panel.inert = !open;
    if (updateHash) {
      if (open) history.replaceState(null, '', '#' + item.id);
      else if (location.hash === '#' + item.id) history.replaceState(null, '', location.pathname + location.search);
    }
  }

  vagas.forEach((item) => {
    $('.vaga__panel', item).inert = true;
    $('.vaga__toggle', item).addEventListener('click', (e) => {
      setOpen(item, e.currentTarget.getAttribute('aria-expanded') !== 'true');
    });
  });

  function openFromHash() {
    const id = decodeURIComponent(location.hash.slice(1));
    const item = id && vagas.find((v) => v.id === id);
    if (!item) return;
    setOpen(item, true, { updateHash: false });
    setTimeout(() => item.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' }), 60);
  }
  window.addEventListener('hashchange', openFromHash);
  openFromHash();

  /* ------------------------------------------------------------------
     2. Botão "Candidatar-me" → leva ao formulário com a vaga escolhida
     ------------------------------------------------------------------ */
  const form = $('#form');
  const f = {
    vaga: $('#vaga'), nome: $('#nome'), apelido: $('#apelido'), email: $('#email'), contacto: $('#contacto'),
    cv: $('#cv'), politica: $('#c-politica'), futuros: $('#c-futuros'), website: $('#website'),
  };

  document.addEventListener('click', (e) => {
    const link = e.target.closest('[data-vaga]');
    if (!link) return;
    e.preventDefault();
    f.vaga.value = link.dataset.vaga;
    clearError('vaga');
    f.vaga.classList.remove('is-prefilled');
    void f.vaga.offsetWidth; // reinicia a animação
    f.vaga.classList.add('is-prefilled');
    $('#candidatura').scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    setTimeout(() => f.nome.focus({ preventScroll: true }), reduceMotion ? 0 : 700);
  });

  /* ------------------------------------------------------------------
     3. Upload do CV
     ------------------------------------------------------------------ */
  const ALLOWED_EXT = ['pdf', 'doc', 'docx'];
  const MAX_BYTES = CFG.MAX_CV_MB * 1024 * 1024;
  const drop = $('#drop');
  const dropEmpty = $('.drop__empty', drop);
  const dropFile = $('.drop__file', drop);

  const extOf = (name) => (name.split('.').pop() || '').toLowerCase();
  const fmtSize = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');

  function renderFile() {
    const file = f.cv.files[0];
    drop.classList.toggle('has-file', !!file);
    dropEmpty.hidden = !!file;
    dropFile.hidden = !file;
    if (file) {
      $('.drop__filename', drop).textContent = file.name;
      $('.drop__filesize', drop).textContent = fmtSize(file.size);
      $('.drop__fileicon', drop).textContent = extOf(file.name).toUpperCase();
    }
  }

  f.cv.addEventListener('change', () => {
    renderFile();
    if (f.cv.files[0]) validateField('cv');
  });
  $('.drop__remove', drop).addEventListener('click', () => {
    f.cv.value = '';
    renderFile();
    f.cv.focus();
  });
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.add('is-dragover')));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.remove('is-dragover')));

  /* ------------------------------------------------------------------
     4. Validação
     ------------------------------------------------------------------ */
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const digits = (s) => s.replace(/\D/g, '');

  const rules = {
    vaga: () => (f.vaga.value ? '' : 'Selecione a vaga a que se quer candidatar.'),
    nome: () => (f.nome.value.trim().length >= 2 ? '' : 'Indique o seu primeiro nome.'),
    apelido: () => (f.apelido.value.trim().length >= 2 ? '' : 'Indique o seu último nome.'),
    email: () => (EMAIL_RE.test(f.email.value.trim()) ? '' : 'Indique um email válido (ex.: nome@dominio.pt).'),
    contacto: () => {
      const v = f.contacto.value.trim();
      const n = digits(v).length;
      return /^[+()\d\s.-]+$/.test(v) && n >= 9 && n <= 15 ? '' : 'Indique um contacto telefónico válido (mínimo 9 dígitos).';
    },
    cv: () => {
      const file = f.cv.files[0];
      if (!file) return 'Anexe o seu CV (PDF, DOC ou DOCX).';
      if (!ALLOWED_EXT.includes(extOf(file.name))) return 'Formato não suportado. Use PDF, DOC ou DOCX.';
      if (file.size === 0) return 'O ficheiro está vazio.';
      if (file.size > MAX_BYTES) return `O ficheiro tem ${fmtSize(file.size)}. O limite é ${CFG.MAX_CV_MB} MB.`;
      return '';
    },
    politica: () => (f.politica.checked ? '' : 'Para submeter a candidatura, tem de aceitar a Política de Privacidade.'),
  };

  function setError(key, msg) {
    const input = f[key];
    const out = $('#' + key + '-err');
    if (out) out.textContent = msg;
    if (key === 'cv') drop.dataset.invalid = msg ? 'true' : 'false';
    input.setAttribute('aria-invalid', msg ? 'true' : 'false');
  }
  const clearError = (key) => setError(key, '');
  function validateField(key) {
    const msg = rules[key]();
    setError(key, msg);
    return !msg;
  }

  Object.keys(rules).forEach((key) => {
    if (key === 'cv') return;
    const ev = key === 'vaga' || key === 'politica' ? 'change' : 'blur';
    f[key].addEventListener(ev, () => validateField(key));
    f[key].addEventListener('input', () => { if (f[key].getAttribute('aria-invalid') === 'true') validateField(key); });
  });

  /* ------------------------------------------------------------------
     5. Envio
     ------------------------------------------------------------------ */
  const statusBox = $('#form-status');
  const submitBtn = $('#submit');
  const submitLabel = $('.btn__label', submitBtn);
  const successBox = $('#success');

  const fileToBase64 = (file) =>
    new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(',')[1] || '');
      r.onerror = () => reject(new Error('Não foi possível ler o ficheiro.'));
      r.readAsDataURL(file);
    });

  // Texto exato dos consentimentos tal como o candidato o viu (fica guardado como prova).
  function consentText(input) {
    const label = $('label[for="' + input.id + '"]');
    const clone = label.cloneNode(true);
    $$('.req', clone).forEach((n) => n.remove());
    return clone.textContent.replace(/\s+/g, ' ').trim();
  }

  async function buildPayload() {
    const file = f.cv.files[0];
    const params = new URLSearchParams(location.search);
    return {
      vaga: f.vaga.value,
      primeiroNome: f.nome.value.trim(),
      ultimoNome: f.apelido.value.trim(),
      email: f.email.value.trim(),
      contacto: f.contacto.value.trim(),
      cv: { nome: file.name, base64: await fileToBase64(file) },
      consentimentos: {
        versao: CFG.CONSENT_VERSION,
        politicaPrivacidade: f.politica.checked,
        contactosFuturos: f.futuros.checked,
        textoPoliticaPrivacidade: consentText(f.politica),
        textoContactosFuturos: consentText(f.futuros),
      },
      origem: {
        pagina: location.origin + location.pathname,
        utm_source: params.get('utm_source') || '',
        utm_medium: params.get('utm_medium') || '',
        utm_campaign: params.get('utm_campaign') || '',
      },
      website: f.website.value, // campo-isco anti-spam (deve estar vazio)
      tempoNaPaginaMs: Date.now() - pageLoadedAt,
    };
  }

  async function send(payload) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 90000);
    try {
      // text/plain evita o pedido "preflight" (CORS), que o Apps Script não suporta.
      const res = await fetch(CFG.SCRIPT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
        signal: ctrl.signal,
      });
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  const demoSend = () => new Promise((resolve) => setTimeout(() => resolve({ ok: true, demo: true }), 1100));

  function setBusy(busy) {
    submitBtn.disabled = busy;
    submitBtn.setAttribute('aria-busy', String(busy));
    submitLabel.textContent = busy ? 'A enviar…' : 'Enviar candidatura';
    $('.spinner', submitBtn).hidden = !busy;
    $('.btn__arrow', submitBtn).hidden = busy;
  }

  function showStatus(msg) {
    statusBox.textContent = msg;
  }

  function showSuccess(res) {
    const vagaTitle = f.vaga.options[f.vaga.selectedIndex].text;
    $('#success-vaga').textContent = vagaTitle;
    $('#success-demo').hidden = !(res && res.demo);
    form.hidden = true;
    successBox.hidden = false;
    successBox.focus();
    successBox.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showStatus('');

    const order = ['vaga', 'nome', 'apelido', 'email', 'contacto', 'cv', 'politica'];
    const invalid = order.filter((k) => !validateField(k));
    if (invalid.length) {
      showStatus('Verifique os campos assinalados antes de enviar.');
      const first = f[invalid[0]];
      first.focus();
      return;
    }
    if (f.website.value) { showSuccess({}); return; } // robô: finge sucesso, não envia

    setBusy(true);
    try {
      const payload = await buildPayload();
      const res = DEMO ? await demoSend() : await send(payload);
      if (res && res.ok) {
        showSuccess(res);
      } else {
        showStatus((res && res.error) || 'Não foi possível enviar a candidatura. Tente novamente dentro de instantes.');
      }
    } catch (err) {
      console.error('[Recrutamento]', err);
      showStatus(
        err && err.name === 'AbortError'
          ? 'O envio demorou demasiado tempo. Verifique a ligação e tente novamente.'
          : 'Não foi possível enviar a candidatura. Verifique a ligação à internet e tente novamente.'
      );
    } finally {
      setBusy(false);
    }
  });

  $('#another').addEventListener('click', () => {
    form.reset();
    renderFile();
    Object.keys(rules).forEach(clearError);
    showStatus('');
    successBox.hidden = true;
    form.hidden = false;
    f.vaga.focus();
  });

  /* ------------------------------------------------------------------
     6. Rodapé
     ------------------------------------------------------------------ */
  const year = $('#ano');
  if (year) year.textContent = new Date().getFullYear();
})();
