// js/admin.js
import { db } from './firebase-config.js';
import {
  doc, setDoc, updateDoc, deleteDoc, addDoc, collection, onSnapshot,
  query, orderBy, limit, runTransaction, serverTimestamp, arrayUnion
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const adminUid = sessionStorage.getItem('bancor_admin_uid');
const adminRole = sessionStorage.getItem('bancor_admin_role');
const adminName = sessionStorage.getItem('bancor_admin_name');

if (!adminUid) {
  window.location.href = 'index.html';
}

document.getElementById('admin-badge').textContent = `${adminRole.toUpperCase()} • @${adminName}`;

if (adminRole !== 'owner') {
  document.getElementById('owner-mods-box').classList.add('hidden');
}

const themeBtn = document.getElementById('theme-btn');
const savedTheme = localStorage.getItem('bancor_theme') || 'light';
document.documentElement.setAttribute('data-theme', savedTheme);
themeBtn.textContent = savedTheme === 'light' ? '🌙' : '☀️';
themeBtn.addEventListener('click', () => {
  const next = document.documentElement.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('bancor_theme', next);
  themeBtn.textContent = next === 'light' ? '🌙' : '☀️';
});

function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  setTimeout(() => t.classList.add('hidden'), 3500);
}

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(c => c.classList.add('hidden'));
    btn.classList.add('active');
    document.getElementById(btn.dataset.tab).classList.remove('hidden');
  });
});

document.getElementById('btn-admin-logout').addEventListener('click', () => {
  sessionStorage.clear();
  window.location.href = 'index.html';
});

let companies = {};
let users = {};
let projects = {};

// 1. EMPRESAS Y REGLAS ECONÓMICAS
document.getElementById('form-create-company').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = document.getElementById('comp-name').value.trim();
  const rank = document.getElementById('comp-rank').value;
  const stockPrice = parseFloat(document.getElementById('comp-price').value);
  const compId = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');

  let initialLoan = 0;
  let initialTreasury = 0;
  if (rank === 'Negocio') { initialLoan = 50000; initialTreasury = 50000; }
  else if (rank === 'Empresa') { initialLoan = 250000; initialTreasury = 250000; }
  else if (rank === 'Matriz') { initialTreasury = 2500000000; }

  await setDoc(doc(db, "companies", compId), {
    name,
    rank,
    stockPrice,
    lastChangePercent: 0,
    treasuryBalance: initialTreasury,
    initialLoan,
    activeLoan: initialLoan,
    lastActivityAt: Date.now(),
    createdAt: serverTimestamp()
  });

  e.target.reset();
  showToast(`Empresa "${name}" (${rank}) creada en bolsa`);
});

onSnapshot(collection(db, "companies"), (snap) => {
  companies = {};
  snap.forEach(d => { companies[d.id] = { id: d.id, ...d.data() }; });

  const listEl = document.getElementById('admin-companies-list');
  const optionsHtml = Object.values(companies).map(c => `<option value="${c.id}">${c.name} (${c.rank})</option>`).join('');

  document.getElementById('news-company').innerHTML = optionsHtml;
  document.getElementById('proj-company').innerHTML = optionsHtml;
  document.getElementById('role-company-select').innerHTML = optionsHtml;
  document.getElementById('audit-company-filter').innerHTML = `<option value="ALL">Todas las Empresas</option>` + optionsHtml;

  const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
  listEl.innerHTML = Object.values(companies).map(c => {
    const isInactive = (Date.now() - (c.lastActivityAt || Date.now())) > SEVEN_DAYS_MS;
    const loanText = c.activeLoan > 0
      ? `Préstamo: ${Number(c.activeLoan).toLocaleString()} DL (Meta: ${(Number(c.initialLoan || c.activeLoan) * 2).toLocaleString()} DL)`
      : `Sin deuda ✅`;

    return `
      <div class="list-item" style="flex-wrap: wrap;">
        <div>
          <div class="item-title">${c.name} <span class="pill">${c.rank}</span> ${isInactive ? '<span class="pill pill-warn">+7d Inactiva</span>' : ''}</div>
          <div class="item-meta">Acción: <strong>${Number(c.stockPrice).toFixed(2)} DL</strong> • Valor/Caja: <strong>${Number(c.treasuryBalance || 0).toLocaleString()} DL</strong> • ${loanText}</div>
        </div>
        <div style="display:flex; gap:6px;">
          ${c.activeLoan === 0 && c.rank !== 'Matriz' ? `<button class="btn btn-ghost" style="padding: 6px 10px; font-size: 0.78rem;" onclick="window.grantNewLoan('${c.id}')">+ Préstamo</button>` : ''}
          <button class="btn btn-danger" style="padding: 6px 10px; font-size: 0.78rem;" onclick="window.deleteCompany('${c.id}')">Cerrar</button>
        </div>
      </div>
    `;
  }).join('');
});

window.grantNewLoan = async (compId) => {
  const comp = companies[compId];
  const amountStr = prompt(`¿De cuántos Dialors será el nuevo préstamo para ${comp.name}? (Ej. 250000)`);
  const amount = parseFloat(amountStr);
  if (!amount || amount <= 0) return;

  await updateDoc(doc(db, "companies", compId), {
    treasuryBalance: (comp.treasuryBalance || 0) + amount,
    initialLoan: amount,
    activeLoan: amount
  });
  showToast(`Préstamo de ${amount.toLocaleString()} DL otorgado a ${comp.name}`);
};

window.deleteCompany = async (compId) => {
  if (!confirm('¿Cerrar y eliminar esta empresa de la bolsa?')) return;
  await deleteDoc(doc(db, "companies", compId));
  showToast('Empresa cerrada');
};

document.getElementById('btn-check-inactivity').addEventListener('click', async () => {
  const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
  let penalizedCount = 0;

  for (const c of Object.values(companies)) {
    if ((Date.now() - (c.lastActivityAt || Date.now())) > SEVEN_DAYS_MS) {
      const newPrice = Math.max(1, Number((c.stockPrice * 0.88).toFixed(2)));
      const newTreasury = Math.max(0, Number(((c.treasuryBalance || 0) * 0.88).toFixed(2)));
      await updateDoc(doc(db, "companies", c.id), {
        stockPrice: newPrice,
        treasuryBalance: newTreasury,
        lastChangePercent: -12
      });
      penalizedCount++;
    }
  }
  showToast(penalizedCount > 0
    ? `Caída del -12% aplicada a ${penalizedCount} empresa(s) inactiva(s)`
    : 'Ninguna empresa supera los 7 días de inactividad');
});

async function applyGrowthAndCheckLoan(compId, percentChange) {
  const comp = companies[compId];
  if (!comp) return;

  const multiplier = 1 + percentChange / 100;
  const newPrice = Math.max(1, Number((comp.stockPrice * multiplier).toFixed(2)));
  const newTreasury = Math.max(0, Number(((comp.treasuryBalance || 0) * multiplier).toFixed(2)));

  let activeLoan = Number(comp.activeLoan || 0);
  let initialLoan = Number(comp.initialLoan || activeLoan);
  let loanCleared = false;

  if (activeLoan > 0 && initialLoan > 0 && newTreasury >= initialLoan * 2) {
    activeLoan = 0;
    initialLoan = 0;
    loanCleared = true;
  }

  await updateDoc(doc(db, "companies", compId), {
    stockPrice: newPrice,
    treasuryBalance: newTreasury,
    lastChangePercent: percentChange,
    activeLoan,
    initialLoan,
    lastActivityAt: Date.now()
  });

  if (loanCleared) {
    await addDoc(collection(db, "transactions"), {
      fromId: compId,
      toId: 'DIMAX_MATRIZ',
      amount: 0,
      type: 'loan_repayment',
      actorDiscordId: adminUid,
      reason: `¡PRÉSTAMO LIQUIDADO! ${comp.name} duplicó su valor en bolsa (${newTreasury.toLocaleString()} DL)`,
      timestamp: serverTimestamp()
    });
    showToast(`🎉 ¡${comp.name} duplicó su valor y su préstamo quedó PAGADO!`);
  }
}

// 2. NOTICIAS Y PROYECTOS
document.getElementById('form-publish-news').addEventListener('submit', async (e) => {
  e.preventDefault();
  const compId = document.getElementById('news-company').value;
  const headline = document.getElementById('news-headline').value.trim();
  const direction = document.getElementById('news-direction').value;
  const importance = parseInt(document.getElementById('news-importance').value, 10);

  const comp = companies[compId];
  if (!comp) return;

  const rawPercent = Number((importance * 3).toFixed(1));
  const impactPercent = direction === 'up' ? rawPercent : -rawPercent;

  await addDoc(collection(db, "news"), {
    companyId: compId,
    headline,
    importance,
    impactPercent,
    authorDiscordId: adminUid,
    createdAt: serverTimestamp()
  });

  await applyGrowthAndCheckLoan(compId, impactPercent);
  e.target.reset();
  showToast(`Noticia publicada: ${comp.name} (${impactPercent >= 0 ? '+' : ''}${impactPercent}%)`);
});

document.getElementById('form-create-project').addEventListener('submit', async (e) => {
  e.preventDefault();
  const companyId = document.getElementById('proj-company').value;
  const title = document.getElementById('proj-title').value.trim();

  await addDoc(collection(db, "projects"), {
    companyId,
    title,
    status: 'activo',
    updates: [],
    createdAt: serverTimestamp()
  });

  await updateDoc(doc(db, "companies", companyId), { lastActivityAt: Date.now() });
  e.target.reset();
  showToast(`Proyecto "${title}" creado`);
});

onSnapshot(collection(db, "projects"), (snap) => {
  projects = {};
  snap.forEach(d => { projects[d.id] = { id: d.id, ...d.data() }; });
  const select = document.getElementById('update-project-select');
  select.innerHTML = Object.values(projects).map(p => {
    const cName = companies[p.companyId]?.name || p.companyId;
    return `<option value="${p.id}">[${cName}] ${p.title}</option>`;
  }).join('');
});

document.getElementById('form-project-update').addEventListener('submit', async (e) => {
  e.preventDefault();
  const projId = document.getElementById('update-project-select').value;
  const text = document.getElementById('update-text').value.trim();
  const importance = parseInt(document.getElementById('update-importance').value, 10);

  const proj = projects[projId];
  if (!proj) return;
  const comp = companies[proj.companyId];

  const boostPercent = Number((importance * 2).toFixed(1));

  await updateDoc(doc(db, "projects", projId), {
    updates: arrayUnion({ text, importance, date: new Date().toISOString() })
  });

  await applyGrowthAndCheckLoan(proj.companyId, boostPercent);
  e.target.reset();
  showToast(`Update publicado (+${boostPercent}% en ${comp.name})`);
});

// 3. USUARIOS, ROLES Y MODS
onSnapshot(collection(db, "users"), (snap) => {
  users = {};
  snap.forEach(d => { users[d.id] = d.data(); });

  const userOpts = Object.values(users).map(u => `<option value="${u.discordId}">${u.displayName} (@${u.discordUsername})</option>`).join('');
  document.getElementById('role-user-select').innerHTML = userOpts;
  document.getElementById('bal-user-select').innerHTML = userOpts;

  const mods = Object.values(users).filter(u => u.systemRole === 'mod');
  document.getElementById('mods-list').innerHTML = mods.length === 0
    ? `<p class="item-meta">No hay moderadores extra asignados.</p>`
    : mods.map(m => `
        <div class="list-item">
          <div>
            <div class="item-title">${m.displayName} (@${m.discordUsername})</div>
            <div class="item-meta">ID: ${m.discordId}</div>
          </div>
          <button class="btn btn-danger" style="padding: 5px 10px; font-size: 0.78rem;" onclick="window.removeMod('${m.discordId}')">Quitar</button>
        </div>
      `).join('');

  document.getElementById('all-users-list').innerHTML = Object.values(users).map(u => `
    <div class="list-item">
      <div>
        <div class="item-title">${u.displayName} <span class="item-meta">(${u.cardNumber})</span></div>
        <div class="item-meta">Saldo: <strong>${Number(u.balance || 0).toLocaleString()} DL</strong> • ID: ${u.discordId}</div>
      </div>
    </div>
  `).join('');
});

document.getElementById('form-assign-company-role').addEventListener('submit', async (e) => {
  e.preventDefault();
  const compId = document.getElementById('role-company-select').value;
  const targetUid = document.getElementById('role-user-select').value;
  const roleName = document.getElementById('role-title').value.trim();
  const importance = parseInt(document.getElementById('role-importance').value, 10);

  await updateDoc(doc(db, "users", targetUid), {
    [`companyRoles.${compId}`]: { roleName, importance }
  });

  e.target.reset();
  showToast(`Rol "${roleName}" (Nivel ${importance}) asignado`);
});

document.getElementById('form-add-mod').addEventListener('submit', async (e) => {
  e.preventDefault();
  const targetId = document.getElementById('mod-discord-id').value.trim();
  if (!users[targetId]) {
    showToast('❌ Ese usuario debe entrar primero a bancor-app para crear su tarjeta');
    return;
  }
  await updateDoc(doc(db, "users", targetId), { systemRole: 'mod' });
  e.target.reset();
  showToast('Moderador autorizado');
});

window.removeMod = async (targetId) => {
  await updateDoc(doc(db, "users", targetId), { systemRole: 'user' });
  showToast('Permisos de moderador retirados');
};

// 4. AUDITORÍA DE MOVIMIENTOS
let allTransactions = [];
const auditQuery = query(collection(db, "transactions"), orderBy("timestamp", "desc"), limit(100));

onSnapshot(auditQuery, (snap) => {
  allTransactions = snap.docs.map(d => d.data());
  renderAuditLogs();
});

document.getElementById('audit-company-filter').addEventListener('change', renderAuditLogs);

function renderAuditLogs() {
  const filter = document.getElementById('audit-company-filter').value;
  const listEl = document.getElementById('audit-logs-list');

  const corpLogs = allTransactions.filter(t => {
    const isCorpTx = t.type === 'company_spend' || t.type === 'loan_repayment';
    if (!isCorpTx) return false;
    return filter === 'ALL' || t.fromId === filter;
  });

  if (corpLogs.length === 0) {
    listEl.innerHTML = `<p class="item-meta">Sin movimientos empresariales registrados todavía.</p>`;
    return;
  }

  listEl.innerHTML = corpLogs.map(t => {
    const compName = companies[t.fromId]?.name || t.fromId;
    const actorName = users[t.actorDiscordId]?.displayName || t.actorDiscordId;
    const dateStr = t.timestamp?.toDate ? t.timestamp.toDate().toLocaleString('es-MX') : 'Reciente';
    return `
      <div class="list-item">
        <div>
          <div class="item-title">[${compName}] ${t.reason}</div>
          <div class="item-meta">Ejecutado por: <strong>${actorName}</strong> (ID: ${t.actorDiscordId}) • ${dateStr}</div>
        </div>
        <div style="font-weight: 700; color: var(--danger);">${t.amount > 0 ? '-' + Number(t.amount).toLocaleString() + ' DL' : 'LIQUIDADO'}</div>
      </div>
    `;
  }).join('');
}

// 5. AJUSTE DE SALDO Y TIENDA
document.getElementById('form-adjust-balance').addEventListener('submit', async (e) => {
  e.preventDefault();
  const targetUid = document.getElementById('bal-user-select').value;
  const amount = parseFloat(document.getElementById('bal-amount').value);
  const reason = document.getElementById('bal-reason').value.trim();

  await runTransaction(db, async (tx) => {
    const uRef = doc(db, "users", targetUid);
    const uSnap = await tx.get(uRef);
    const newBal = Math.max(0, (uSnap.data().balance || 0) + amount);
    tx.update(uRef, { balance: newBal });

    const logRef = doc(collection(db, "transactions"));
    tx.set(logRef, {
      fromId: 'BANCOR_ADMIN',
      toId: targetUid,
      amount: Math.abs(amount),
      type: amount >= 0 ? 'admin_deposit' : 'admin_deduct',
      actorDiscordId: adminUid,
      reason,
      timestamp: serverTimestamp()
    });
  });

  e.target.reset();
  showToast('Saldo actualizado');
});

document.getElementById('form-add-store-item').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = document.getElementById('store-item-name').value.trim();
  const price = parseFloat(document.getElementById('store-item-price').value);
  const description = document.getElementById('store-item-desc').value.trim();

  await addDoc(collection(db, "store_items"), { name, price, description });
  e.target.reset();
  showToast('Producto agregado a la tienda');
});

onSnapshot(collection(db, "store_items"), (snap) => {
  document.getElementById('admin-store-list').innerHTML = snap.docs.map(d => {
    const item = d.data();
    return `
      <div class="list-item">
        <div>
          <div class="item-title">${item.name} — ${item.price} DL</div>
          <div class="item-meta">${item.description || ''}</div>
        </div>
        <button class="btn btn-danger" style="padding: 5px 10px; font-size: 0.78rem;" onclick="window.deleteStoreItem('${d.id}')">Borrar</button>
      </div>
    `;
  }).join('');
});

window.deleteStoreItem = async (id) => {
  await deleteDoc(doc(db, "store_items", id));
  showToast('Producto eliminado');
};
