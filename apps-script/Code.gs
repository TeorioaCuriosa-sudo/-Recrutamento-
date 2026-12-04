/**
 * Grupo TeoriaCuriosa — Recrutamento
 * Backend em Google Apps Script (Aplicação Web) que recebe as candidaturas da landing page e:
 *   1. guarda o CV numa pasta do Google Drive, organizada por vaga e por candidato;
 *   2. guarda uma cópia do formulário preenchido, com os consentimentos dados (PDF), junto do CV;
 *   3. regista a candidatura numa folha de cálculo ("Candidaturas") com os consentimentos;
 *   4. (opcional) envia email de confirmação ao candidato e/ou aviso interno.
 *
 * COMO INSTALAR: ver o ficheiro LEIA-ME.md.
 * IMPORTANTE: cria este script em script.google.com como projeto INDEPENDENTE (não dentro de uma folha ou
 * documento) e na conta Google que vai guardar os CVs. Quem tiver acesso à pasta do Drive NÃO vê o script.
 */

/* =====================  CONFIGURAÇÃO  ===================== */
const CONFIG = {
  // Pasta principal no Drive. Se ROOT_FOLDER_ID estiver vazio, é criada uma pasta com este nome na raiz do Drive.
  ROOT_FOLDER_NAME: 'Recrutamento - Grupo TeoriaCuriosa',
  ROOT_FOLDER_ID: '',            // opcional: ID de uma pasta já existente (o que vem depois de /folders/ no URL)
  SHEET_NAME: 'Candidaturas',    // nome da folha de cálculo de registo (criada dentro da pasta principal)

  TIMEZONE: 'Europe/Lisbon',
  SENDER_NAME: 'Grupo TeoriaCuriosa',
  SENDER_EMAIL: 'geral@teoriacuriosa.pt', // endereço que aparece como remetente. Tem de estar configurado em "Enviar como" no Gmail da conta que corre o script; se não estiver, o email sai da conta do script
  PRIVACY_EMAIL: 'geral@teoriacuriosa.pt', // contacto da Política de Privacidade: recebe as respostas e os pedidos de retirada de consentimento

  CONFIRM_TO_CANDIDATE: true,    // envia ao candidato um email a confirmar a receção e os consentimentos dados
  NOTIFY_EMAIL: '',              // opcional: email interno a avisar a cada nova candidatura (vazio = desligado)

  MAX_CV_BYTES: 5 * 1024 * 1024, // tem de coincidir com MAX_CV_MB da página
  MIN_MS_ON_PAGE: 2000,          // submissões mais rápidas do que isto são tratadas como robôs

  // Vagas aceites. A chave tem de ser igual ao valor (value) das opções do formulário no index.html.
  VAGAS: {
    'diretor-loja-seguros': 'Diretor de Loja – Seguros',
    'consultor-seguros': 'Consultor de Seguros',
    'gestor-credito': 'Gestor(a) de Crédito',
    'diretor-comercial-credito': 'Diretor(a) Comercial – Crédito',
  },
};

const EXT_MIME = {
  pdf: MimeType.PDF,
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

const SHEET_HEADERS = [
  'ID', 'Data/Hora', 'Vaga', 'Primeiro nome', 'Último nome', 'Email', 'Contacto',
  'Consentimento: política de privacidade', 'Consentimento: contactos futuros', 'Versão dos textos',
  'Texto aceite: política de privacidade', 'Texto: contactos futuros',
  'utm_source', 'utm_medium', 'utm_campaign', 'Página',
  'Ficheiro do CV', 'Link do CV', 'Link da pasta', 'Link do formulário (PDF)',
];

/* =====================  PONTOS DE ENTRADA (web app)  ===================== */

function doPost(e) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return json_({ ok: false, error: 'O sistema está ocupado. Tente novamente dentro de instantes.' });
  try {
    const raw = e && e.postData && e.postData.contents;
    if (!raw) throw new UserError('Pedido vazio.');
    let data;
    try { data = JSON.parse(raw); } catch (_) { throw new UserError('Pedido inválido.'); }
    const result = processar_(data);
    return json_({ ok: true, id: result.id });
  } catch (err) {
    if (err instanceof UserError) return json_({ ok: false, error: err.message });
    console.error(err && err.stack ? err.stack : err);
    return json_({ ok: false, error: 'Ocorreu um erro ao guardar a candidatura. Tente novamente mais tarde.' });
  } finally {
    lock.releaseLock();
  }
}

function doGet() {
  return json_({ ok: true, servico: 'recrutamento', estado: 'online' });
}

/* =====================  LÓGICA PRINCIPAL  ===================== */

function processar_(data) {
  // 1) Anti-spam silencioso: campo-isco preenchido ou envio demasiado rápido → responde "ok" sem guardar nada.
  if (data.website || !(Number(data.tempoNaPaginaMs) >= CONFIG.MIN_MS_ON_PAGE)) return { id: 'ignorado' };

  // 2) Validação e limpeza
  const c = validar_(data);

  // 3) Duplicado (duplo clique / reenvio após falha de rede): devolve sucesso sem criar nova pasta
  const cache = CacheService.getScriptCache();
  const dupKey = 'dup_' + Utilities.base64EncodeWebSafe(
    Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, c.email + '|' + c.vagaId));
  const previous = cache.get(dupKey);
  if (previous) return { id: previous };

  // 4) Pastas: Raiz / Vaga / "AAAA-MM-DD - Nome Apelido - ID"
  const now = new Date();
  const id = 'C-' + Utilities.formatDate(now, CONFIG.TIMEZONE, 'yyyyMMdd-HHmmss') + '-' + Utilities.getUuid().slice(0, 4).toUpperCase();
  const root = getRootFolder_();
  const vagaFolder = getOrCreateSubfolder_(root, CONFIG.VAGAS[c.vagaId]);
  const folderName = Utilities.formatDate(now, CONFIG.TIMEZONE, 'yyyy-MM-dd') + ' - ' + c.nome + ' ' + c.apelido + ' - ' + id;
  const folder = vagaFolder.createFolder(safeName_(folderName));

  // 5) CV (o tipo de ficheiro é decidido pela extensão validada, não pelo que o browser diz)
  const cvBlob = Utilities.newBlob(c.cvBytes, EXT_MIME[c.cvExt], safeName_('CV - ' + c.nome + ' ' + c.apelido + '.' + c.cvExt));
  const cvFile = folder.createFile(cvBlob);

  // 6) Cópia do formulário (dados + consentimentos) em PDF
  const dataHora = Utilities.formatDate(now, CONFIG.TIMEZONE, 'yyyy-MM-dd HH:mm:ss');
  const pdfBlob = Utilities.newBlob(comprovativoHtml_(id, dataHora, c), 'text/html', 'comprovativo.html')
    .getAs(MimeType.PDF).setName(safeName_('Formulário - ' + c.nome + ' ' + c.apelido + '.pdf'));
  const pdfFile = folder.createFile(pdfBlob);

  // 7) Registo na folha de cálculo
  const sheet = getSheet_(root);
  sheet.appendRow([
    id, dataHora, CONFIG.VAGAS[c.vagaId], c.nome, c.apelido, c.email, c.contacto,
    c.consentPolitica ? 'Sim' : 'Não', c.consentFuturos ? 'Sim' : 'Não', c.consentVersao,
    c.textoPolitica, c.textoFuturos,
    c.utm_source, c.utm_medium, c.utm_campaign, c.pagina,
    cvFile.getName(), cvFile.getUrl(), folder.getUrl(), pdfFile.getUrl(),
  ].map((v, i) => (i === 6 ? v : sheetSafe_(v)))); // coluna 7 (contacto) é texto simples: não leva apóstrofo

  cache.put(dupKey, id, 600);

  // 8) Emails (uma falha aqui não invalida a candidatura)
  try { enviarEmails_(id, c, folder.getUrl()); } catch (err) { console.error('Email: ' + err); }

  return { id: id };
}

function validar_(d) {
  const vagaId = String(d.vaga || '');
  if (!CONFIG.VAGAS[vagaId]) throw new UserError('Vaga inválida. Atualize a página e tente novamente.');

  const nome = limpo_(d.primeiroNome, 60);
  const apelido = limpo_(d.ultimoNome, 60);
  if (nome.length < 2 || apelido.length < 2) throw new UserError('Indique o primeiro e o último nome.');

  const email = limpo_(d.email, 120).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new UserError('Indique um email válido.');

  const contacto = limpo_(d.contacto, 24);
  const nDigitos = contacto.replace(/\D/g, '').length;
  if (!/^[+()\d\s.-]+$/.test(contacto) || nDigitos < 9 || nDigitos > 15) throw new UserError('Indique um contacto telefónico válido.');

  const cons = d.consentimentos || {};
  if (cons.politicaPrivacidade !== true) throw new UserError('É necessário aceitar a Política de Privacidade para submeter a candidatura.');

  const cv = d.cv || {};
  const cvNome = String(cv.nome || '');
  const cvExt = (cvNome.split('.').pop() || '').toLowerCase();
  if (!EXT_MIME[cvExt]) throw new UserError('Formato do CV não suportado. Use PDF, DOC ou DOCX.');
  if (!cv.base64 || typeof cv.base64 !== 'string') throw new UserError('Anexe o seu CV.');
  let cvBytes;
  try { cvBytes = Utilities.base64Decode(cv.base64); } catch (_) { throw new UserError('Não foi possível ler o CV. Tente novamente.'); }
  if (!cvBytes.length) throw new UserError('O ficheiro do CV está vazio.');
  if (cvBytes.length > CONFIG.MAX_CV_BYTES) throw new UserError('O CV excede o tamanho máximo permitido.');

  const origem = d.origem || {};
  return {
    vagaId, nome, apelido, email, contacto, cvExt, cvBytes,
    consentPolitica: true,
    consentFuturos: cons.contactosFuturos === true,
    consentVersao: limpo_(cons.versao, 40),
    textoPolitica: limpo_(cons.textoPoliticaPrivacidade, 600),
    textoFuturos: limpo_(cons.textoContactosFuturos, 600),
    pagina: limpo_(origem.pagina, 300),
    utm_source: limpo_(origem.utm_source, 100),
    utm_medium: limpo_(origem.utm_medium, 100),
    utm_campaign: limpo_(origem.utm_campaign, 100),
  };
}

/* =====================  DRIVE / FOLHA  ===================== */

function getRootFolder_() {
  const props = PropertiesService.getScriptProperties();
  const cached = CONFIG.ROOT_FOLDER_ID || props.getProperty('ROOT_FOLDER_ID');
  if (cached) {
    try { return DriveApp.getFolderById(cached); } catch (_) { /* pasta apagada: cria outra */ }
  }
  const it = DriveApp.getFoldersByName(CONFIG.ROOT_FOLDER_NAME);
  const folder = it.hasNext() ? it.next() : DriveApp.createFolder(CONFIG.ROOT_FOLDER_NAME);
  props.setProperty('ROOT_FOLDER_ID', folder.getId());
  return folder;
}

function getOrCreateSubfolder_(parent, name) {
  const safe = safeName_(name);
  const it = parent.getFoldersByName(safe);
  return it.hasNext() ? it.next() : parent.createFolder(safe);
}

function getSheet_(root) {
  const props = PropertiesService.getScriptProperties();
  const savedId = props.getProperty('SHEET_ID');
  let ss = null;
  if (savedId) {
    try { ss = SpreadsheetApp.openById(savedId); } catch (_) { ss = null; }
  }
  if (!ss) {
    ss = SpreadsheetApp.create(CONFIG.SHEET_NAME);
    DriveApp.getFileById(ss.getId()).moveTo(root);
    props.setProperty('SHEET_ID', ss.getId());
  }
  let sheet = ss.getSheets()[0];
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, SHEET_HEADERS.length).setValues([SHEET_HEADERS]).setFontWeight('bold').setBackground('#F7EDD8');
    sheet.setFrozenRows(1);
    sheet.getRange('G:G').setNumberFormat('@'); // coluna do contacto como texto (mantém o "+351")
  }
  return sheet;
}

/* =====================  COMPROVATIVO PDF + EMAILS  ===================== */

function comprovativoHtml_(id, dataHora, c) {
  const sim = '<b style="color:#2F7D4F">✔ SIM</b>';
  const nao = '<b style="color:#B3261E">✘ NÃO</b>';
  return '<html><head><meta charset="utf-8"></head><body style="font-family:Arial,Helvetica,sans-serif;color:#20282D;font-size:12px;line-height:1.5;padding:12px">' +
    '<div style="border-bottom:3px solid #C8891E;padding-bottom:10px;margin-bottom:18px">' +
    '<div style="font-size:11px;letter-spacing:2px;color:#8A5C0B">GRUPO TEORIACURIOSA</div>' +
    '<div style="font-size:20px;font-weight:bold">Formulário de candidatura e consentimentos</div></div>' +
    '<table style="border-collapse:collapse;width:100%;margin-bottom:18px">' +
    linha_('Referência', id) + linha_('Data e hora', dataHora + ' (' + CONFIG.TIMEZONE + ')') +
    linha_('Vaga', CONFIG.VAGAS[c.vagaId]) + linha_('Candidato', c.nome + ' ' + c.apelido) +
    linha_('Email', c.email) + linha_('Contacto', c.contacto) + linha_('Versão dos textos', c.consentVersao) +
    linha_('Página de origem', c.pagina) + '</table>' +
    '<div style="font-size:14px;font-weight:bold;margin:6px 0 8px">Consentimentos prestados</div>' +
    '<div style="border:1px solid #E6DFCF;border-radius:6px;padding:10px 12px;margin-bottom:10px"><div>' + sim + '</div>' +
    '<div style="margin-top:4px;color:#444">' + esc_(c.textoPolitica) + '</div></div>' +
    '<div style="border:1px solid #E6DFCF;border-radius:6px;padding:10px 12px;margin-bottom:10px"><div>' + (c.consentFuturos ? sim : nao) + '</div>' +
    '<div style="margin-top:4px;color:#444">' + esc_(c.textoFuturos) + '</div></div>' +
    '<div style="margin-top:22px;font-size:10px;color:#777">Documento gerado automaticamente no momento da submissão da candidatura através da página de recrutamento.</div>' +
    '</body></html>';
}

function linha_(k, v) {
  return '<tr><td style="padding:5px 8px;border-bottom:1px solid #eee;width:34%;color:#555">' + esc_(k) +
    '</td><td style="padding:5px 8px;border-bottom:1px solid #eee"><b>' + esc_(v) + '</b></td></tr>';
}

/* Envia o email a partir de SENDER_EMAIL (alias "Enviar como" do Gmail). Se o alias não existir, usa o remetente normal da conta. */
function aliasDisponivel_() {
  if (!CONFIG.SENDER_EMAIL) return false;
  try {
    return GmailApp.getAliases().some(function (a) { return a.toLowerCase() === CONFIG.SENDER_EMAIL.toLowerCase(); });
  } catch (err) {
    console.error('Aliases: ' + err);
    return false;
  }
}

function htmlParaTexto_(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|tr|div)>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n').trim();
}

function enviar_(m) {
  if (aliasDisponivel_()) {
    const opts = { from: CONFIG.SENDER_EMAIL, name: m.name, htmlBody: m.htmlBody };
    if (m.replyTo) opts.replyTo = m.replyTo;
    GmailApp.sendEmail(m.to, m.subject, htmlParaTexto_(m.htmlBody), opts);
  } else {
    console.warn('Alias ' + CONFIG.SENDER_EMAIL + ' não configurado em "Enviar como": o email sai da conta do script.');
    MailApp.sendEmail(m);
  }
}

function enviarEmails_(id, c, pastaUrl) {
  const vaga = CONFIG.VAGAS[c.vagaId];
  if (CONFIG.CONFIRM_TO_CANDIDATE) {
    enviar_({
      to: c.email,
      name: CONFIG.SENDER_NAME,
      replyTo: CONFIG.PRIVACY_EMAIL,
      subject: 'Candidatura submetida com sucesso — ' + vaga,
      htmlBody:
        '<div style="font-family:Arial,Helvetica,sans-serif;color:#20282D;line-height:1.6;max-width:560px">' +
        '<p>Olá ' + esc_(c.nome) + ',</p>' +
        '<p style="font-size:18px"><b>Candidatura submetida com sucesso!</b></p>' +
        '<p>Recebemos a sua candidatura para a posição de <b>' + esc_(vaga) + '</b> e agradecemos o seu interesse em fazer parte da nossa equipa.</p>' +
        '<p>Caso o seu perfil seja selecionado, entraremos em contacto consigo. Caso não seja selecionado, manteremos o seu CV na nossa base de dados para futuras oportunidades de emprego.</p>' +
        '<p>Registámos os seguintes consentimentos:<br>' +
        '• Política de Privacidade: <b>aceite</b><br>' +
        '• Contactos futuros sobre outras oportunidades: <b>' + (c.consentFuturos ? 'autorizado' : 'não autorizado') + '</b></p>' +
        '<p>Pode retirar qualquer consentimento a qualquer momento, escrevendo para <a href="mailto:' + CONFIG.PRIVACY_EMAIL + '">' + CONFIG.PRIVACY_EMAIL + '</a>.</p>' +
        '<p style="color:#777;font-size:12px">Referência: ' + esc_(id) + '</p>' +
        '<p>Grupo TeoriaCuriosa</p></div>',
    });
  }
  if (CONFIG.NOTIFY_EMAIL) {
    enviar_({
      to: CONFIG.NOTIFY_EMAIL,
      name: CONFIG.SENDER_NAME,
      subject: 'Nova candidatura — ' + vaga + ' — ' + c.nome + ' ' + c.apelido,
      htmlBody: '<p><b>' + esc_(c.nome + ' ' + c.apelido) + '</b> candidatou-se a <b>' + esc_(vaga) + '</b>.</p>' +
        '<p>Email: ' + esc_(c.email) + '<br>Contacto: ' + esc_(c.contacto) + '<br>Contactos futuros: ' + (c.consentFuturos ? 'Sim' : 'Não') + '</p>' +
        '<p><a href="' + pastaUrl + '">Abrir pasta no Drive</a></p>',
    });
  }
}

/* =====================  UTILITÁRIOS  ===================== */

class UserError extends Error {}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
function limpo_(v, max) {
  return String(v == null ? '' : v).replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
function safeName_(s) {
  return String(s).replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120);
}
function esc_(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
// Impede "injeção de fórmulas" na folha de cálculo (valores que começam por = + - @)
function sheetSafe_(v) {
  return typeof v === 'string' && /^[=+\-@]/.test(v) ? "'" + v : v;
}

/* =====================  FUNÇÕES AUXILIARES (correr à mão no editor)  ===================== */

/** Corre UMA vez: pede as autorizações e cria a pasta e a folha de registo. */
function setup() {
  const root = getRootFolder_();
  const sheet = getSheet_(root);
  console.log('Pasta principal: ' + root.getUrl());
  console.log('Folha de registo: ' + sheet.getParent().getUrl());
  console.log(aliasDisponivel_()
    ? 'Remetente dos emails: ' + CONFIG.SENDER_EMAIL + ' (ok)'
    : 'ATENÇÃO: ' + CONFIG.SENDER_EMAIL + ' não está em "Enviar como" no Gmail desta conta. Os emails vão sair de ' + Session.getEffectiveUser().getEmail() + '.');
}

/** Simula uma candidatura completa (com CV de teste) para confirmares que tudo funciona, sem usar o site. */
function testarCandidatura() {
  const pdfMinimo = 'JVBERi0xLjQKMSAwIG9iajw8L1R5cGUvQ2F0YWxvZy9QYWdlcyAyIDAgUj4+ZW5kb2JqCjIgMCBvYmo8PC9UeXBlL1BhZ2VzL0tpZHNbMyAwIFJdL0NvdW50IDE+PmVuZG9iagozIDAgb2JqPDwvVHlwZS9QYWdlL1BhcmVudCAyIDAgUi9NZWRpYUJveFswIDAgMjAwIDIwMF0+PmVuZG9iagp0cmFpbGVyPDwvUm9vdCAxIDAgUj4+CiUlRU9GCg==';
  const r = processar_({
    vaga: Object.keys(CONFIG.VAGAS)[0],
    primeiroNome: 'Teste', ultimoNome: 'Automático', email: Session.getEffectiveUser().getEmail() || 'teste@exemplo.pt', contacto: '+351 912 345 678',
    cv: { nome: 'cv-teste.pdf', base64: pdfMinimo },
    consentimentos: {
      versao: 'teste', politicaPrivacidade: true, contactosFuturos: true,
      textoPoliticaPrivacidade: 'Li e aceito a Política de Privacidade (texto de teste).',
      textoContactosFuturos: 'Autorizo contactos futuros (texto de teste).',
    },
    origem: { pagina: 'teste-no-editor', utm_source: '', utm_medium: '', utm_campaign: '' },
    website: '', tempoNaPaginaMs: 60000,
  });
  console.log('Candidatura de teste criada: ' + r.id + ' — confirma a pasta e a folha no Drive.');
}
