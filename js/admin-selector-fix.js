// Fixes live company selectors and renders the selected company's manager panels.
import { db } from './firebase-config.js';
import {
  collection, deleteField, deleteDoc, doc, onSnapshot, orderBy, query, updateDoc
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const companies = new Map();
const users = new Map();
const projects = new Map();
const news = new Map();
const caps = { Negocio: 50000, Subsidiaria: 125000, Empresa: 250000, Corporación: 1000000, Matriz: 0 };
const ranks = Object.keys(caps);
const safe = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const money = (value) => Number(value || 0).toLocaleString('es-MX', { maximumFractionDigits: 2 });
const toast = (message) => {
  const element = document.getElementById('toast');
  element.textContent = message;
  element.classList.remove('hidden');
  setTimeout(() => element.classList.add('hidden'), 3500);
};

// Native select menus need explicit foreground/background colors in both OS themes.
const style = document.createElement('style');
style.textContent = `
  select.input-field { color: var(--text-primary) !important; background-color: var(--input-bg) !important; }
  select.input-field option { color: #172235; background: #f5f7fa; }
  [data-theme="dark"] select.input-field option { color: #f8fafc; background: #182333; }
  [data-theme="dark"] .admin-manager-note,
  [data-theme="dark"] .admin-history-detail,
  [data-theme="dark"] .item-meta { color: #c3cede; }
  [data-theme="dark"] .admin-manager-empty { color: #b7c3d4; }
  [data-theme="dark"] .admin-manager-row { border-color: rgba(255,255,255,.18); }
  [data-theme="dark"] .admin-manager .btn-ghost { color: #e2e8f0; border-color: rgba(255,255,255,.25); }
  [data-theme="dark"] .admin-manager .btn-danger { color: #ff9a9a; }
`;
document.head.append(style);

function renderCompanyOptions() {
  const selectors = ['manage-company-select', 'history-company-select', 'manage-role-company'];
  for (const id of selectors) {
    const select = document.getElementById(id);
    if (!select) continue;
    const previous = select.value;
    const options = [...companies.values()].map((company) =>
      `<option value="${safe(company.id)}">${safe(company.name || company.id)} (${safe(company.rank || 'Negocio')})</option>`
    ).join('');
    select.innerHTML = options || '<option value="">No hay empresas creadas</option>';
    if ([...companies.values()].some((company) => company.id === previous)) select.value = previous;
  }
  renderCompanyDetails();
  renderCompanyHistory();
  renderCompanyRoles();
}

function renderCompanyDetails() {
  const companyId = document.getElementById('manage-company-select')?.value;
  const company = companies.get(companyId);
  const summary = document.getElementById('manage-company-summary');
  const input = document.getElementById('new-company-loan');
  const loanButton = document.getElementById('btn-request-company-loan');
  const upgradeSelect = document.getElementById('upgrade-company-rank');
  const upgradeButton = document.getElementById('btn-upgrade-company');
  const capText = document.getElementById('company-loan-cap');
  if (!company) {
    if (summary) summary.textContent = companies.size ? 'Selecciona una empresa.' : 'No hay empresas registradas.';
    if (input) input.disabled = true;
    if (loanButton) loanButton.disabled = true;
    if (upgradeButton) upgradeButton.disabled = true;
    if (upgradeSelect) upgradeSelect.innerHTML = '<option value="">Sin niveles disponibles</option>';
    if (capText) capText.textContent = '';
    return;
  }
  const rank = company.rank || 'Negocio';
  const rankIndex = ranks.indexOf(rank);
  const nextRanks = rankIndex < 0 ? ranks : ranks.slice(rankIndex + 1);
  upgradeSelect.innerHTML = nextRanks.length
    ? nextRanks.map((item) => `<option value="${safe(item)}">${safe(item)}</option>`).join('')
    : '<option value="">Nivel máximo</option>';
  upgradeSelect.disabled = !nextRanks.length;
  upgradeButton.disabled = !nextRanks.length;

  const cap = caps[rank] ?? 50000;
  const debt = Number(company.activeLoan || 0);
  summary.textContent = `${rank} • Tesorería/valor: ${money(company.treasuryBalance)} DL • Deuda activa: ${money(debt)} DL`;
  input.disabled = debt > 0 || cap <= 0;
  input.max = cap;
  input.placeholder = cap > 0 ? `Máximo ${money(cap)} DL` : 'Sin préstamos para Matriz';
  loanButton.disabled = debt > 0 || cap <= 0;
  capText.textContent = cap > 0
    ? `Tope de préstamo para ${rank}: ${money(cap)} DL. Se habilita al liquidar la deuda actual.`
    : 'La Matriz no puede solicitar préstamos desde este panel.';
}

function renderCompanyHistory() {
  const companyId = document.getElementById('history-company-select')?.value;
  const newsList = document.getElementById('manage-news-list');
  const projectsList = document.getElementById('manage-projects-list');
  if (!newsList || !projectsList) return;
  const companyNews = [...news.values()].filter((item) => item.companyId === companyId);
  const companyProjects = [...projects.values()].filter((item) => item.companyId === companyId);
  newsList.innerHTML = companyNews.length ? companyNews.map((item) => `<article class="admin-manager-row"><div><strong>${safe(item.headline || item.title || 'Noticia')}</strong><div class="admin-history-detail">Impacto: ${Number(item.impactPercent || 0)}% · Importancia: ${Number(item.importance || 0)}</div></div><div class="admin-manager-actions"><button class="btn btn-ghost" data-action="edit-news" data-id="${safe(item.id)}">Editar</button><button class="btn btn-danger" data-action="delete-news" data-id="${safe(item.id)}">Borrar</button></div></article>`).join('') : '<p class="admin-manager-empty">Selecciona una empresa con noticias o publica una nueva.</p>';
  projectsList.innerHTML = companyProjects.length ? companyProjects.map((item) => `<article class="admin-manager-row"><div><strong>${safe(item.title || 'Proyecto')}</strong><div class="admin-history-detail">Estado: ${safe(item.status || 'activo')} · ${Array.isArray(item.updates) ? item.updates.length : 0} updates</div>${(item.updates || []).map((update, index) => `<div class="admin-history-detail">• ${safe(update.text)} <button class="btn btn-ghost" type="button" data-action="delete-update" data-id="${safe(item.id)}" data-index="${index}">Quitar update</button></div>`).join('')}</div><div class="admin-manager-actions"><button class="btn btn-ghost" data-action="edit-project" data-id="${safe(item.id)}">Editar</button><button class="btn btn-danger" data-action="delete-project" data-id="${safe(item.id)}">Borrar</button></div></article>`).join('') : '<p class="admin-manager-empty">Selecciona una empresa con proyectos o crea uno nuevo.</p>';
}

function renderCompanyRoles() {
  const companyId = document.getElementById('manage-role-company')?.value;
  const list = document.getElementById('manage-roles-list');
  if (!list) return;
  const assigned = [...users.entries()].flatMap(([userId, user]) => {
    const role = user.companyRoles?.[companyId];
    return role ? [{ userId, user, role }] : [];
  });
  list.innerHTML = assigned.length ? assigned.map(({ userId, user, role }) => `<article class="admin-manager-row"><div><strong>${safe(user.displayName || user.discordUsername || userId)}</strong><div class="admin-history-detail">${safe(role.roleName || 'Sin título')} · Importancia ${Number(role.importance || 0)} · ${safe(user.discordUsername ? `@${user.discordUsername}` : userId)}</div></div><div class="admin-manager-actions"><button class="btn btn-ghost" data-action="edit-role" data-user="${safe(userId)}">Editar</button><button class="btn btn-danger" data-action="remove-role" data-user="${safe(userId)}">Quitar</button></div></article>`).join('') : '<p class="admin-manager-empty">Selecciona una empresa con roles asignados.</p>';
}

// The original enhancement module referenced an undefined renderManagers(). Keep this global
// callback for its existing listeners, and attach direct listeners for reliable module behavior.
window.renderManagers = () => {
  renderCompanyDetails();
  renderCompanyHistory();
  renderCompanyRoles();
};
document.getElementById('manage-company-select')?.addEventListener('change', renderCompanyDetails);
document.getElementById('history-company-select')?.addEventListener('change', renderCompanyHistory);
document.getElementById('manage-role-company')?.addEventListener('change', renderCompanyRoles);

async function editHistory(event) {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const { action, id } = button.dataset;
  try {
    if (action === 'edit-news' || action === 'delete-news') {
      const item = news.get(id);
      if (!item) return;
      if (action === 'edit-news') {
        const headline = prompt('Editar titular:', item.headline || item.title || '');
        if (headline === null || !headline.trim()) return;
        await updateDoc(doc(db, 'news', id), { headline: headline.trim() });
        toast('Noticia actualizada.');
      } else if (confirm('¿Borrar esta noticia?')) {
        await deleteDoc(doc(db, 'news', id));
        toast('Noticia borrada.');
      }
    } else if (action === 'edit-project' || action === 'delete-project') {
      const item = projects.get(id);
      if (!item) return;
      if (action === 'edit-project') {
        const title = prompt('Editar nombre del proyecto:', item.title || '');
        if (title === null || !title.trim()) return;
        const status = prompt('Estado del proyecto:', item.status || 'activo');
        if (status === null) return;
        await updateDoc(doc(db, 'projects', id), { title: title.trim(), status: status.trim() || 'activo' });
        toast('Proyecto actualizado.');
      } else if (confirm('¿Borrar este proyecto y sus updates?')) {
        await deleteDoc(doc(db, 'projects', id));
        toast('Proyecto borrado.');
      }
    } else if (action === 'delete-update') {
      const item = projects.get(id);
      const index = Number(button.dataset.index);
      if (!item || !Array.isArray(item.updates) || !item.updates[index]) return;
      await updateDoc(doc(db, 'projects', id), { updates: item.updates.filter((_, current) => current !== index) });
      toast('Update eliminado.');
    }
  } catch (error) { toast(`Error: ${error.message}`); }
}
document.getElementById('manage-news-list')?.addEventListener('click', editHistory);
document.getElementById('manage-projects-list')?.addEventListener('click', editHistory);
document.getElementById('manage-roles-list')?.addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const userId = button.dataset.user;
  const companyId = document.getElementById('manage-role-company').value;
  const user = users.get(userId);
  if (!user || !companyId) return;
  try {
    if (button.dataset.action === 'edit-role') {
      const current = user.companyRoles?.[companyId] || {};
      const roleName = prompt('Nombre del puesto:', current.roleName || '');
      if (roleName === null || !roleName.trim()) return;
      const importanceText = prompt('Importancia (1 a 10):', String(current.importance || 1));
      if (importanceText === null) return;
      const importance = Number(importanceText);
      if (!Number.isInteger(importance) || importance < 1 || importance > 10) return toast('Importancia válida: 1 a 10.');
      await updateDoc(doc(db, 'users', userId), { [`companyRoles.${companyId}`]: { roleName: roleName.trim(), importance } });
      toast('Rol actualizado.');
    } else if (button.dataset.action === 'remove-role' && confirm('¿Quitar este rol de la empresa?')) {
      await updateDoc(doc(db, 'users', userId), { [`companyRoles.${companyId}`]: deleteField() });
      toast('Rol quitado.');
    }
  } catch (error) { toast(`Error: ${error.message}`); }
});

document.getElementById('btn-upgrade-company')?.addEventListener('click', async () => {
  const companyId = document.getElementById('manage-company-select').value;
  const company = companies.get(companyId);
  const rank = document.getElementById('upgrade-company-rank').value;
  if (!company || !rank) return toast('Selecciona empresa y nivel superior.');
  if (ranks.indexOf(rank) <= ranks.indexOf(company.rank)) return toast('El nivel debe ser superior al actual.');
  if (!confirm(`¿Subir ${company.name} a ${rank}?`)) return;
  try {
    await updateDoc(doc(db, 'companies', companyId), { rank, lastActivityAt: Date.now() });
    toast(`${company.name} ahora es ${rank}.`);
  } catch (error) { toast(`Error: ${error.message}`); }
});
document.getElementById('btn-request-company-loan')?.addEventListener('click', async () => {
  const companyId = document.getElementById('manage-company-select').value;
  const company = companies.get(companyId);
  const amount = Number(document.getElementById('new-company-loan').value);
  if (!company) return toast('Selecciona una empresa.');
  const cap = caps[company.rank] ?? 50000;
  if (!Number.isFinite(amount) || amount <= 0 || amount > cap) return toast(`El máximo para ${company.rank} es ${money(cap)} DL.`);
  try {
    await updateDoc(doc(db, 'companies', companyId), {
      treasuryBalance: Number(company.treasuryBalance || 0) + amount,
      initialLoan: amount,
      activeLoan: amount,
      lastActivityAt: Date.now()
    });
    document.getElementById('new-company-loan').value = '';
    toast(`Préstamo de ${money(amount)} DL registrado.`);
  } catch (error) { toast(`Error: ${error.message}`); }
});

onSnapshot(collection(db, 'companies'), (snapshot) => {
  companies.clear();
  snapshot.forEach((item) => companies.set(item.id, { id: item.id, ...item.data() }));
  renderCompanyOptions();
});
onSnapshot(collection(db, 'users'), (snapshot) => {
  users.clear();
  snapshot.forEach((item) => users.set(item.id, item.data()));
  renderCompanyRoles();
});
onSnapshot(collection(db, 'projects'), (snapshot) => {
  projects.clear();
  snapshot.forEach((item) => projects.set(item.id, { id: item.id, ...item.data() }));
  renderCompanyHistory();
});
onSnapshot(query(collection(db, 'news'), orderBy('createdAt', 'desc')), (snapshot) => {
  news.clear();
  snapshot.forEach((item) => news.set(item.id, { id: item.id, ...item.data() }));
  renderCompanyHistory();
});
