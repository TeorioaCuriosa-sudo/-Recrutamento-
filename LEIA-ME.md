# Landing Page de Recrutamento — Grupo TeoriaCuriosa

Página estática (HTML + CSS + JS, sem frameworks) com as vagas em dropdown e um formulário de candidatura.
Cada candidatura guarda o CV e uma cópia do formulário (PDF com os consentimentos) no Google Drive, através de um Google Apps Script.

## O que contém

| Ficheiro | Para quê |
|---|---|
| `index.html` | A página. Tem um bloco **CONFIGURAÇÃO** no `<head>` (URL do script, versão dos consentimentos). |
| `politica-privacidade-recrutamento.html` | Cópia da Política de Privacidade — Recrutamento (a que está no Webflow), para ficar junto desta página. |
| `assets/` | Estilos, JavaScript, logótipos, ícones das redes sociais e fontes (Poppins + DM Sans, alojadas localmente). |
| `apps-script/Code.gs` | O sistema automatizado que guarda CVs e consentimentos no Drive. |

## 1. Pôr o sistema do Drive a funcionar (≈10 minutos)

Faz isto **na conta Google que vai guardar os CVs**.

1. Abre <https://script.google.com> → **Novo projeto**. Tem de ser um projeto independente (não abras o script a partir de uma folha ou documento) — assim, quem tiver acesso à pasta do Drive não vê o código.
2. Apaga o conteúdo de `Código.gs` e cola o conteúdo do ficheiro `apps-script/Code.gs`.
3. No topo do script, em `CONFIG`, confirma as vagas e (opcional) preenche `NOTIFY_EMAIL` para receberes um aviso a cada candidatura.
4. Escolhe a função **`setup`** no menu superior e carrega em **Executar**. Autoriza o acesso quando o Google pedir (Drive, Folhas de cálculo, Email). Isto cria no Drive a pasta **"Recrutamento - Grupo TeoriaCuriosa"** e a folha **"Candidaturas"**.
5. Opcional, mas recomendado: executa **`testarCandidatura`**. Deve aparecer uma candidatura de teste na pasta, na folha e no teu email. Apaga-a depois.
6. **Implementar → Nova implementação → tipo "Aplicação Web"**
   - Executar como: **Eu**
   - Quem tem acesso: **Qualquer pessoa**
   - Copia o **URL da aplicação Web** (termina em `/exec`).
7. Abre `index.html`, procura `SCRIPT_URL` e cola o URL no lugar de `COLE_AQUI_O_URL_DO_APPS_SCRIPT`.

> Sempre que alterares o `Code.gs`, tens de fazer **Implementar → Gerir implementações → editar → Nova versão** para a alteração entrar em vigor (o URL mantém-se).

## 2. O que fica guardado no Drive

```
Recrutamento - Grupo TeoriaCuriosa/
├── Candidaturas                       (folha de cálculo com todos os registos)
├── Consultor de Seguros/
│   └── 2026-12-02 - Ana Teste - C-20261202-101500-AB12/
│       ├── CV - Ana Teste.pdf
│       └── Formulário - Ana Teste.pdf      (dados do formulário + consentimentos, com data, hora e texto exato aceite)
├── Gestor(a) de Crédito/ …
```

A folha **Candidaturas** regista, por candidato: data/hora, vaga, nome, email, contacto, consentimento da política,
consentimento para contactos futuros (Sim/Não), versão e texto exato dos consentimentos, origem (`utm_*`) e links para o CV, pasta e formulário em PDF.
Para filtrar quem pode ser contactado no futuro, usa a coluna **"Consentimento: contactos futuros"**.

Se partilhares a pasta com outras pessoas, partilha **só a pasta** (nunca o projeto do Apps Script).

## 3. Antes de publicar — confirma estes pontos

- **Política de Privacidade:** é uma **cópia** da página do Webflow (texto idêntico), guardada em `politica-privacidade-recrutamento.html`, e é para aí que apontam o consentimento e o rodapé. Se a política mudar no Webflow, atualiza também este ficheiro.
- **A política em si:** não indica um prazo concreto de conservação ("período aplicável"). Convém definir esse prazo (também para quem aceita contactos futuros) antes de entrar no ar.
- **Textos dos consentimentos:** estão em `index.html` (secção do formulário). Convém serem validados por quem trata da proteção de dados. Se os alterares, muda também `CONSENT_VERSION` — a versão fica registada em cada candidatura. O pedido de retirada do consentimento aponta para `geral@teoriacuriosa.pt`, o contacto indicado na política.
- **Texto inicial:** o parágrafo do topo é um texto provisório, entre comentários `TEXTO INICIAL`, para substituíres.
- **Retenção:** depois de definido o prazo, apaga os CVs expirados (e os de quem não deu consentimento para contactos futuros). Usa a folha "Candidaturas" para os identificar.

## 4. Publicar a página

Basta alojar a pasta tal como está (por exemplo GitHub Pages, como na campanha Black Friday). Para testar localmente, serve a pasta com
`python -m http.server` e abre `http://localhost:8000` (abrir o ficheiro diretamente também funciona, exceto o envio real do formulário).

Enquanto o `SCRIPT_URL` não estiver preenchido, o formulário corre em **modo de demonstração**: valida tudo, mostra a mensagem de sucesso com um aviso, mas não envia nada.

## 5. Editar conteúdo

- **Vagas:** em `index.html`, cada vaga é um bloco `<article class="vaga" id="…">`. Para acrescentar uma vaga, duplica um bloco, muda o `id`, e acrescenta a mesma vaga (mesmo `id`) à lista `<select id="vaga">` e a `CONFIG.VAGAS` no `Code.gs` (e faz nova versão da implementação).
- **Ligação direta a uma vaga:** `…/index.html#consultor-seguros` abre essa vaga já aberta (útil para anúncios no LinkedIn/Meta). Parâmetros `?utm_source=…&utm_medium=…&utm_campaign=…` ficam registados na folha.
- **Cores e fontes** (as do site da Teoria): variáveis no topo de `assets/style.css` — dourado `#C8891E`, azul-ardósia `#20282D`, títulos em Poppins e texto em DM Sans.

## Proteções incluídas

Campo-isco e tempo mínimo na página contra robôs · validação do lado do servidor (vaga, formato PDF/DOC/DOCX, tamanho máximo 5 MB, email, contacto) ·
bloqueio de reenvios duplicados · proteção contra injeção de fórmulas na folha · o tipo de ficheiro do CV é decidido pelo servidor, não pelo browser.
O URL do Apps Script fica visível no código da página (é inevitável numa página estática), por isso o script só aceita candidaturas bem formadas e não expõe dados.
