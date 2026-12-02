// Stabilizes the company selectors added by admin-enhancements.js and refreshes their panels.
// This module intentionally reuses the existing manager UI instead of creating duplicate IDs.
import { db } from './firebase-config.js';
import { collection, onSnapshot, orderBy, query } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const companies = new Map();
const users = new Map();
const projects = new Map();
const news = new Map();
const loanCaps = { Negocio: 50000, Subsidiaria: 125000, Empresa: 250000, Corporación: 1000000, Matriz: 0 };
const rankOrder = ['Negocio', 'Subsidiaria', 'Empresa', 'Corporación', 'Matriz'];
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const formatMoney = (value) => Number(value || 0).toLocaleString('es-MX', { maximumFractionDigits: 2 });

// Prevent a ReferenceError in the earlier enhancement module; install functional refresh below.
window.renderManagers = () => {};

function renderCompanyManager() {
  const select = document.getElementById('manage-company-select');
  if (!select) return;
  const company = companies.get(select.value);
  const summary = document.getElementById('manage-company-summary');
  const loanInput = document.getElementById('new-company-loan');
  const loanButton = document.getElementById('btn-request-company-loan');
  const upgradeSelect = document.getElementById('upgrade-company-rank');
  const upgradeButton = document.getElementById('btn-upgrade-company');
  const capText = document.getElementById('company-loan-cap');
  if (!company) {
    summary.textContent = companies.size ? 'Selecciona una empresa.' : 'No hay empresas creadas en Firebase.';
    loanInput.disabled = true;
    loanButton.disabled = true;
    upgradeSelect.disabled = true;
    upgradeButton.disabled = true;
    capText.textContent = '';
    return;
  }
  const rank = company.rank || 'Negocio';
  const cap = loanCaps[rank] ?? 50000;
  const debt = Number(company.activeLoan || 0);
  summary.textContent = `${company.name || company.id} · ${rank} · Tesorería: ${formatMoney(company.treasuryBalance)} DL · Deuda: ${formatMoney(debt)} DL`;
  const nextRanks = rankOrder.slice(Math.max(0, rankOrder.indexOf(rank) + 1));
  upgradeSelect.innerHTML = nextRanks.length ? nextRanks.map((item) => `<option value="${escapeHtml(item)}">${escapeHtml(item)}</option>`).join('') : '<option value="">Nivel máximo</option>';
  upgradeSelect.disabled = !nextRanks.length;
  upgradeButton.disabled = !nextRanks.length;
  loanInput.disabled = debt > 0 || cap <= 0;
  loanInput.max = cap;
  loanInput.placeholder = cap > 0 ? `Máximo ${formatMoney(cap)} DL` : 'Sin préstamos para Matriz';
  loanButton.disabled = debt > 0 || cap <= 0;
  capText.textContent = cap > 0 ? `Máximo ${formatMoney(cap)} DL para ${rank}; se habilita al liquidar la deuda actual.` : 'La Matriz no puede solicitar préstamos.';
}
function renderHistory() {
  const companyId = document.getElementById('history-company-select')?.value;
  const newsList = document.getElementById('manage-news-list');
  const projectList = document.getElementById('manage-projects-list');
  if (!newsList || !projectList) return;
  const companyNews = [...news.values()].filter((item) => item.companyId === companyId);
  const companyProjects = [...projects.values()].filter((item) => item.companyId === companyId);
  newsList.innerHTML = companyNews.length ? companyNews.map((item) => `<article class="admin-manager-row"><div><strong>${escapeHtml(item.headline || item.title || 'Noticia')}</strong><div class="admin-history-detail">Impacto: ${Number(item.impactPercent || 0)}% · Importancia: ${Number(item.importance || 0)}</div></div><div class="admin-manager-actions"><button class="btn btn-ghost" data-action="edit-news" data-id="${escapeHtml(item.id)}">Editar</button><button class="btn btn-danger" data-action="delete-news" data-id="${escapeHtml(item.id)}">Borrar</button></div></article>`).join('') : '<p class="admin-manager-empty">No hay noticias para esta empresa.</p>';
  projectList.innerHTML = companyProjects.length ? companyProjects.map((item) => `<article class="admin-manager-row"><div><strong>${escapeHtml(item.title || 'Proyecto')}</strong><div class="admin-history-detail">Estado: ${escapeHtml(item.status || 'activo')} · ${(item.updates || []).length} updates</div></div><div class="admin-manager-actions"><button class="btn btn-ghost" data-action="edit-project" data-id="${escapeHtml(item.id)}">Editar</button><button class="btn btn-danger" data-action="delete-project" data-id="${escapeHtml(item.id)}">Borrar</button></div></article>`).join('') : '<p class="admin-manager-empty">No hay proyectos para esta empresa.</p>';
}
function renderRoles() {
  const companyId = document.getElementById('manage-role-company')?.value;
  const list = document.getElementById('manage-roles-list');
  if (!list) return;
  const roles = [...users.entries()].flatMap(([userId, user]) => user.companyRoles?.[companyId] ? [{ userId, user, role: user.companyRoles[companyId] }] : []);
  list.innerHTML = roles.length ? roles.map(({ userId, user, role }) => `<article class="admin-manager-row"><div><strong>${escapeHtml(user.displayName || user.discordUsername || userId)}</strong><div class="admin-history-detail">${escapeHtml(role.roleName || 'Sin título')} · Importancia ${Number(role.importance || 0)} · ${escapeHtml(user.discordUsername ? `@${user.discordUsername}` : userId)}</div></div><div class="admin-manager-actions"><button class="btn btn-ghost" data-action="edit-role" data-user="${escapeHtml(userId)}">Editar</button><button class="btn btn-danger" data-action="remove-role" data-user="${escapeHtml(userId)}">Quitar</button></div></article>`).join('') : '<p class="admin-manager-empty">No hay roles asignados para esta empresa.</p>';
}
function refreshSelectors() {
  const options = [...companies.values()].map((company) => `<option value="${escapeHtml(company.id)}">${escapeHtml(company.name || company.id)} (${escapeHtml(company.rank || 'Negocio')})</option>`).join('');
  for (const id of ['manage-company-select', 'history-company-select', 'manage-role-company']) {
    const select = document.getElementById(id);
    if (!select) continue;
    const previous = select.value;
    select.innerHTML = options || '<option value="">No hay empresas creadas en Firebase</option>';
    if ([...companies.values()].some((company) => company.id === previous)) select.value = previous;
  }
  renderCompanyManager();
  renderHistory();
  renderRoles();
}
window.renderManagers = () => { renderCompanyManager(); renderHistory(); renderRoles(); };

// Bind after the existing enhancement module creates its manager panels.
const bindManagerControls = () => {
  document.getElementById('manage-company-select')?.addEventListener('change', renderCompanyManager);
  document.getElementById('history-company-select')?.addEventListener('change', renderHistory);
  document.getElementById('manage-role-company')?.addEventListener('change', renderRoles);
};
bindManagerControls();

onSnapshot(collection(db, 'companies'), (snapshot) => {
  companies.clear();
  snapshot.forEach((item) => companies.set(item.id, { id: item.id, ...item.data() }));
  refreshSelectors();
});
onSnapshot(collection(db, 'users'), (snapshot) => {
  users.clear();
  snapshot.forEach((item) => users.set(item.id, item.data()));
  renderRoles();
});
onSnapshot(collection(db, 'projects'), (snapshot) => {
  projects.clear();
  snapshot.forEach((item) => projects.set(item.id, { id: item.id, ...item.data() }));
  renderHistory();
});
onSnapshot(query(collection(db, 'news'), orderBy('createdAt', 'desc')), (snapshot) => {
  news.clear();
  snapshot.forEach((item) => news.set(item.id, { id: item.id, ...item.data() }));
  renderHistory();
});
