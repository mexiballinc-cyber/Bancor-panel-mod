// Admin management extensions: company loans/upgrades, news/projects CRUD, and company roles.
import { db } from './firebase-config.js';
import {
  addDoc, collection, deleteDoc, deleteField, doc, onSnapshot, orderBy,
  query, runTransaction, serverTimestamp, updateDoc, where
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const adminUid = sessionStorage.getItem('bancor_admin_uid');
const companies = new Map();
const users = new Map();
const projects = new Map();
const news = new Map();
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const formatMoney = (value) => Number(value || 0).toLocaleString('es-MX', { maximumFractionDigits: 2 });
const notify = (message) => {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.classList.remove('hidden');
  setTimeout(() => toast.classList.add('hidden'), 3500);
};

function addManagerUI() {
  const companyTab = document.getElementById('tab-companies');
  const newsTab = document.getElementById('tab-news');
  const rolesTab = document.getElementById('tab-roles');

  const companyPanel = document.createElement('section');
  companyPanel.className = 'glass-panel section-card admin-manager';
  companyPanel.innerHTML = `<div class="section-title">Gestionar empresa, rango y préstamos</div>
    <p class="admin-manager-note">Los préstamos solo se habilitan cuando no hay deuda activa. Se liquidan cuando el valor de tesorería alcanza el doble del préstamo; el movimiento queda en auditoría.</p>
    <div class="admin-manager-toolbar"><label class="input-group">Empresa<select id="manage-company-select" class="input-field"></select></label><div id="manage-company-summary" class="item-meta"></div></div>
    <div class="grid-2"><div><label class="input-group">Subir nivel<select id="upgrade-company-rank" class="input-field"></select></label><button id="btn-upgrade-company" class="btn btn-ghost" type="button">Guardar nuevo nivel</button></div>
    <div><label class="input-group">Nuevo préstamo (DL)<input id="new-company-loan" class="input-field" type="number" min="1" step="0.01" placeholder="Monto (según nivel)" /></label><button id="btn-request-company-loan" class="btn btn-primary" type="button">Registrar préstamo</button><p id="company-loan-cap" class="item-meta"></p></div></div>`;
  companyTab.append(companyPanel);

  const historyPanel = document.createElement('section');
  historyPanel.className = 'glass-panel section-card admin-manager';
  historyPanel.innerHTML = `<div class="section-title">Administrar noticias y proyectos</div><p class="admin-manager-note">Elige una empresa para revisar sus publicaciones. Puedes editar o borrar noticias, proyectos y updates.</p>
    <div class="admin-manager-toolbar"><label class="input-group">Empresa<select id="history-company-select" class="input-field"></select></label></div>
    <div class="grid-2"><div><h3>Noticias</h3><div id="manage-news-list" class="admin-manager-list"></div></div><div><h3>Proyectos y updates</h3><div id="manage-projects-list" class="admin-manager-list"></div></div></div>`;
  newsTab.append(historyPanel);

  const rolesPanel = document.createElement('section');
  rolesPanel.className = 'glass-panel section-card admin-manager';
  rolesPanel.innerHTML = `<div class="section-title">Administrar roles por empresa</div><p class="admin-manager-note">Selecciona una empresa para editar el título/importancia de cada persona o quitarle el rol.</p>
    <div class="admin-manager-toolbar"><label class="input-group">Empresa<select id="manage-role-company" class="input-field"></select></label></div>
    <div id="manage-roles-list" class="admin-manager-list"></div>`;
  rolesTab.append(rolesPanel);

  ['manage-company-select', 'history-company-select', 'manage-role-company'].forEach((id) => {
    document.getElementById(id).addEventListener('change', renderManagers);
  });
  document.getElementById('btn-upgrade-company').addEventListener('click', upgradeSelectedCompany);
  document.getElementById('btn-request-company-loan').addEventListener('click', issueSelectedCompanyLoan);
}

const rankOrder = ['Negocio', 'Subsidiaria', 'Empresa', 'Corporación', 'Matriz'];
const loanCaps = { Negocio: 50000, Subsidiaria: 125000, Empresa: 250000, Corporación: 1000000, Matriz: 0 };
function makeOptions(selectedId) {
  return [...companies.values()].map((company) => `<option value="${escapeHtml(company.id)}" ${company.id === selectedId ? 'selected' : ''}>${escapeHtml(company.name)} (${escapeHtml(company.rank)})</option>`).join('');
}
function refreshCompanySelects() {
  const ids = ['manage-company-select', 'history-company-select', 'manage-role-company'];
  for (const id of ids) {
    const select = document.getElementById(id);
    const previous = select.value;
    select.innerHTML = makeOptions(previous) || '<option value="">No hay empresas creadas</option>';
  }
  const companyId = document.getElementById('manage-company-select').value;
  const company = companies.get(companyId);
  const nextRanks = company ? rankOrder.slice(rankOrder.indexOf(company.rank) + 1) : [];
  document.getElementById('upgrade-company-rank').innerHTML = nextRanks.length
    ? nextRanks.map((rank) => `<option value="${rank}">${rank}</option>`).join('')
    : '<option value="">Nivel máximo</option>';
}
function renderCompanyManager() {
  const id = document.getElementById('manage-company-select').value;
  const company = companies.get(id);
  const summary = document.getElementById('manage-company-summary');
  const loanField = document.getElementById('new-company-loan');
  const loanButton = document.getElementById('btn-request-company-loan');
  if (!company) {
    summary.textContent = 'Crea o selecciona una empresa para administrar sus finanzas.';
    loanField.disabled = true;
    loanButton.disabled = true;
    document.getElementById('company-loan-cap').textContent = '';
    return;
  }
  const rank = company.rank || 'Negocio';
  const cap = loanCaps[rank] ?? 50000;
  const activeLoan = Number(company.activeLoan || 0);
  summary.textContent = `${rank} • Tesorería/valor: ${formatMoney(company.treasuryBalance)} DL • Deuda: ${formatMoney(activeLoan)} DL`;
  loanField.disabled = activeLoan > 0 || cap <= 0;
  loanField.max = cap;
  loanButton.disabled = activeLoan > 0 || cap <= 0;
  document.getElementById('company-loan-cap').textContent = cap > 0
    ? `Tope para ${rank}: ${formatMoney(cap)} DL. Debe estar liquidado el préstamo anterior.`
    : 'La Matriz no puede solicitar préstamos desde este panel.';
}
async function upgradeSelectedCompany() {
  const companyId = document.getElementById('manage-company-select').value;
  const company = companies.get(companyId);
  const rank = document.getElementById('upgrade-company-rank').value;
  if (!company || !rank || rankOrder.indexOf(rank) <= rankOrder.indexOf(company.rank)) return notify('Selecciona un nivel superior válido.');
  if (!confirm(`¿Subir ${company.name} de ${company.rank} a ${rank}?`)) return;
  try {
    await updateDoc(doc(db, 'companies', companyId), { rank, lastActivityAt: Date.now() });
    notify(`${company.name} ahora es ${rank}.`);
  } catch (error) { notify(`No se pudo actualizar: ${error.message}`); }
}
async function issueSelectedCompanyLoan() {
  const companyId = document.getElementById('manage-company-select').value;
  const company = companies.get(companyId);
  const amount = Number(document.getElementById('new-company-loan').value);
  if (!company) return notify('Selecciona una empresa.');
  const cap = loanCaps[company.rank] ?? 50000;
  if (!Number.isFinite(amount) || amount <= 0 || amount > cap) return notify(`El préstamo debe ser de 1 a ${formatMoney(cap)} DL para este nivel.`);
  try {
    await runTransaction(db, async (transaction) => {
      const companyRef = doc(db, 'companies', companyId);
      const snapshot = await transaction.get(companyRef);
      if (!snapshot.exists()) throw new Error('La empresa ya no existe.');
      const current = snapshot.data();
      const currentCap = loanCaps[current.rank] ?? 50000;
      if (current.rank === 'Matriz' || amount > currentCap) throw new Error('El monto excede el límite del nivel actual.');
      if (Number(current.activeLoan || 0) > 0) throw new Error('La empresa todavía tiene un préstamo activo.');
      transaction.update(companyRef, {
        treasuryBalance: Number(current.treasuryBalance || 0) + amount,
        initialLoan: amount,
        activeLoan: amount,
        lastActivityAt: Date.now()
      });
      transaction.set(doc(collection(db, 'transactions')), {
        fromId: companyId, toId: 'DIMAX_MATRIZ', amount, type: 'loan_issue', actorDiscordId: adminUid,
        reason: `Préstamo emitido a ${current.name || company.name}; meta de liquidación: ${formatMoney(amount * 2)} DL`,
        timestamp: serverTimestamp()
      });
    });
    document.getElementById('new-company-loan').value = '';
    notify(`Préstamo de ${formatMoney(amount)} DL registrado para ${company.name}.`);
  } catch (error) { notify(`No se pudo emitir el préstamo: ${error.message}`); }
}

async function checkLoanSettlement(companyId) {
  const reference = doc(db, 'companies', companyId);
  try {
    await runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(reference);
      if (!snapshot.exists()) return;
      const company = snapshot.data();
      const loan = Number(company.activeLoan || 0);
      const initialLoan = Number(company.initialLoan || loan);
      if (!loan || !initialLoan || Number(company.treasuryBalance || 0) < initialLoan * 2) return;
      transaction.update(reference, { activeLoan: 0, initialLoan: 0 });
      transaction.set(doc(collection(db, 'transactions')), {
        fromId: companyId, toId: 'DIMAX_MATRIZ', amount: 0, type: 'loan_repayment', actorDiscordId: adminUid,
        reason: `Préstamo liquidado automáticamente: ${company.name || companyId} duplicó el valor de ${formatMoney(initialLoan)} DL.`,
        timestamp: serverTimestamp()
      });
    });
  } catch (error) { console.error('No se pudo comprobar la liquidación:', error); }
}

function renderNewsAndProjects() {
  const companyId = document.getElementById('history-company-select').value;
  const companyNews = [...news.values()].filter((item) => item.companyId === companyId);
  const companyProjects = [...projects.values()].filter((item) => item.companyId === companyId);
  const newsList = document.getElementById('manage-news-list');
  const projectList = document.getElementById('manage-projects-list');
  newsList.innerHTML = companyNews.length ? companyNews.map((item) => `<article class="admin-manager-row"><div><strong>${escapeHtml(item.headline || item.title || 'Noticia')}</strong><div class="admin-history-detail">Impacto: ${Number(item.impactPercent || 0)}% · Importancia: ${Number(item.importance || 0)}</div></div><div class="admin-manager-actions"><button class="btn btn-ghost" data-action="edit-news" data-id="${escapeHtml(item.id)}">Editar</button><button class="btn btn-danger" data-action="delete-news" data-id="${escapeHtml(item.id)}">Borrar</button></div></article>`).join('') : '<p class="admin-manager-empty">No hay noticias para esta empresa.</p>';
  projectList.innerHTML = companyProjects.length ? companyProjects.map((item) => `<article class="admin-manager-row"><div><strong>${escapeHtml(item.title || 'Proyecto')}</strong><div class="admin-history-detail">Estado: ${escapeHtml(item.status || 'activo')} · ${Array.isArray(item.updates) ? item.updates.length : 0} updates</div>${(item.updates || []).map((update, index) => `<div class="admin-history-detail">• ${escapeHtml(update.text)} <button class="btn btn-ghost" data-action="delete-project-update" data-id="${escapeHtml(item.id)}" data-index="${index}" type="button">Quitar update</button></div>`).join('')}</div><div class="admin-manager-actions"><button class="btn btn-ghost" data-action="edit-project" data-id="${escapeHtml(item.id)}">Editar</button><button class="btn btn-danger" data-action="delete-project" data-id="${escapeHtml(item.id)}">Borrar</button></div></article>`).join('') : '<p class="admin-manager-empty">No hay proyectos para esta empresa.</p>';
}
async function manageHistoryAction(event) {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const { action, id } = button.dataset;
  try {
    if (action === 'edit-news' || action === 'delete-news') {
      const item = news.get(id);
      if (!item) return;
      if (action === 'edit-news') {
        const headline = prompt('Editar titular de la noticia:', item.headline || item.title || '');
        if (headline === null || !headline.trim()) return;
        await updateDoc(doc(db, 'news', id), { headline: headline.trim() });
        notify('Titular actualizado.');
      } else if (confirm('¿Borrar esta noticia?')) {
        await deleteDoc(doc(db, 'news', id));
        notify('Noticia borrada.');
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
        notify('Proyecto actualizado.');
      } else if (confirm('¿Borrar este proyecto y sus updates?')) {
        await deleteDoc(doc(db, 'projects', id));
        notify('Proyecto borrado.');
      }
    } else if (action === 'delete-project-update') {
      const item = projects.get(id);
      const index = Number(button.dataset.index);
      if (!item || !Array.isArray(item.updates) || !item.updates[index]) return;
      const updates = item.updates.filter((_, currentIndex) => currentIndex !== index);
      await updateDoc(doc(db, 'projects', id), { updates });
      notify('Update eliminado.');
    }
  } catch (error) { notify(`No se pudo completar: ${error.message}`); }
}

function renderRoles() {
  const companyId = document.getElementById('manage-role-company').value;
  const list = document.getElementById('manage-roles-list');
  const assigned = [...users.entries()].flatMap(([userId, user]) => {
    const role = user.companyRoles?.[companyId];
    return role ? [{ userId, user, role }] : [];
  });
  list.innerHTML = assigned.length ? assigned.map(({ userId, user, role }) => `<article class="admin-manager-row"><div><strong>${escapeHtml(user.displayName || user.discordUsername || userId)}</strong><div class="admin-history-detail">${escapeHtml(role.roleName || 'Sin título')} · Importancia ${Number(role.importance || 0)} · ${escapeHtml(user.discordUsername ? `@${user.discordUsername}` : userId)}</div></div><div class="admin-manager-actions"><button class="btn btn-ghost" data-action="edit-role" data-user="${escapeHtml(userId)}">Editar</button><button class="btn btn-danger" data-action="remove-role" data-user="${escapeHtml(userId)}">Quitar</button></div></article>`).join('') : '<p class="admin-manager-empty">No hay personas con rol en esta empresa.</p>';
}
async function manageRoleAction(event) {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  const companyId = document.getElementById('manage-role-company').value;
  const userId = button.dataset.user;
  const user = users.get(userId);
  if (!user || !companyId) return;
  try {
    if (button.dataset.action === 'edit-role') {
      const current = user.companyRoles?.[companyId] || {};
      const roleName = prompt('Editar nombre del puesto:', current.roleName || '');
      if (roleName === null || !roleName.trim()) return;
      const importanceText = prompt('Importancia del rol (1 a 10):', String(current.importance || 1));
      if (importanceText === null) return;
      const importance = Number(importanceText);
      if (!Number.isInteger(importance) || importance < 1 || importance > 10) return notify('La importancia debe estar entre 1 y 10.');
      await updateDoc(doc(db, 'users', userId), { [`companyRoles.${companyId}`]: { roleName: roleName.trim(), importance } });
      notify('Rol actualizado.');
    } else if (confirm(`¿Quitar el rol de ${user.displayName || user.discordUsername} en esta empresa?`)) {
      await updateDoc(doc(db, 'users', userId), { [`companyRoles.${companyId}`]: deleteField() });
      notify('Rol quitado.');
    }
  } catch (error) { notify(`No se pudo modificar el rol: ${error.message}`); }
}

addManagerUI();
document.getElementById('manage-news-list').addEventListener('click', manageHistoryAction);
document.getElementById('manage-projects-list').addEventListener('click', manageHistoryAction);
document.getElementById('manage-roles-list').addEventListener('click', manageRoleAction);
onSnapshot(collection(db, 'companies'), (snapshot) => {
  companies.clear();
  snapshot.forEach((item) => companies.set(item.id, { id: item.id, ...item.data() }));
  refreshCompanySelects();
  renderCompanyManager();
  renderNewsAndProjects();
  renderRoles();
  for (const company of companies.values()) {
    if (Number(company.activeLoan || 0) > 0) checkLoanSettlement(company.id);
  }
});
onSnapshot(collection(db, 'users'), (snapshot) => {
  users.clear();
  snapshot.forEach((item) => users.set(item.id, item.data()));
  renderRoles();
});
onSnapshot(collection(db, 'projects'), (snapshot) => {
  projects.clear();
  snapshot.forEach((item) => projects.set(item.id, { id: item.id, ...item.data() }));
  renderNewsAndProjects();
});
onSnapshot(query(collection(db, 'news'), orderBy('createdAt', 'desc')), (snapshot) => {
  news.clear();
  snapshot.forEach((item) => news.set(item.id, { id: item.id, ...item.data() }));
  renderNewsAndProjects();
});
