import { getState, update, currentUser, can } from '../store.js';
import { askCohost, cohostSuggestions } from '../engine/cohost.js';
import { card, table, badge, toast, avatar } from '../ui.js';
import { esc, timeAgo, fmtDateTime } from '../util.js';

export function render(mount) {
  const s = getState();
  const me = currentUser();
  const history = s.cohostHistory || [];

  mount.innerHTML = `
  <div class="pageHead">
    <div><h1>AI CoHost <span class="badge b-ok">novità</span></h1>
      <p class="muted">Chiedi in linguaggio naturale: risponde in pochi secondi sui dati reali dell'account, nel rispetto dei permessi.</p></div>
    <div class="pageActions"><button class="btn ghost" id="clear">Pulisci cronologia</button></div>
  </div>

  <div class="cohostWrap">
    <div class="cohostChat" id="chat">
      ${history.length ? history.map(renderAnswer).join('') : `
        <div class="cohostEmpty">
          <div class="cohostAvatar">🤖</div>
          <h3>Ciao ${esc(me.name.split(' ')[0])}, cosa vuoi sapere?</h3>
          <p class="muted">Capisco nativamente ADR, occupazione, channel mix, buchi di calendario, owner statement e categorie di recensioni.
          ${me.role === 'owner' ? '<br><b>Vedi solo i dati delle tue strutture.</b>' : ''}</p>
        </div>`}
    </div>

    <div class="cohostSuggest">
      ${cohostSuggestions().map((q) => `<button class="sugg" data-q="${esc(q)}">${esc(q)}</button>`).join('')}
    </div>

    <form class="cohostForm" id="askForm">
      <input class="inp" name="q" placeholder="Es. quanto ho fatturato il mese scorso?" autocomplete="off" ${can('cohost.use') ? '' : 'disabled'}>
      <button class="btn primary" type="submit" ${can('cohost.use') ? '' : 'disabled'}>Chiedi</button>
    </form>
    ${can('cohost.use') ? '' : '<p class="muted small">Il tuo ruolo non ha il permesso <code>cohost.use</code>. Un amministratore può abilitarlo da Impostazioni → Utenti.</p>'}
  </div>
  `;

  const ask = (q) => {
    const res = askCohost(q);
    if (!res) return;
    update((st) => {
      st.cohostHistory = st.cohostHistory || [];
      st.cohostHistory.push(res);
      if (st.cohostHistory.length > 30) st.cohostHistory.shift();
    }, 'cohost');
    render(mount);
    const chat = mount.querySelector('#chat');
    if (chat) chat.scrollTop = chat.scrollHeight;
  };

  mount.querySelector('#askForm').onsubmit = (e) => {
    e.preventDefault();
    const v = e.target.q.value.trim();
    if (v) ask(v);
  };
  mount.querySelectorAll('[data-q]').forEach((el) => el.onclick = () => ask(el.dataset.q));
  mount.querySelector('#clear').onclick = () => {
    update((st) => { st.cohostHistory = []; }, 'cohost-clear');
    render(mount);
  };

  const chat = mount.querySelector('#chat');
  if (chat) chat.scrollTop = chat.scrollHeight;
}

function renderAnswer(a) {
  return `
  <div class="qaBlock">
    <div class="qUser"><span class="qBubble">${esc(a.question)}</span></div>
    <div class="qBot">
      <div class="cohostAvatar small">🤖</div>
      <div class="qCard">
        <h4>${a.headline}</h4>
        <p>${a.body}</p>
        ${a.table ? `<div class="tableWrap"><table class="tbl">
          <thead><tr>${a.table.cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
          <tbody>${a.table.rows.map((r) => `<tr>${r.map((c) => `<td>${c == null ? '—' : esc(String(c))}</td>`).join('')}</tr>`).join('')}</tbody>
        </table></div>` : ''}
        <div class="qFoot">
          ${a.scopeNote ? `<span class="muted small">🔒 ${esc(a.scopeNote)}</span>` : ''}
          ${a.link ? `<a class="btn tiny ghost" href="${a.link}">Apri la sezione →</a>` : ''}
          <span class="muted small">${timeAgo(a.at)} · intent <code>${esc(a.intent)}</code></span>
        </div>
      </div>
    </div>
  </div>`;
}
