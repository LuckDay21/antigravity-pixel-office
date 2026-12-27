import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';

// ---------------------------------------------------------------------------
// 1. MCP App Handshake & State
// ---------------------------------------------------------------------------

const app = new App({ name: 'Pixel Office', version: '0.1.0' }, {});

let snapshot = null;
let activeTab = 'team';
let selectedRole = 'pm';
let canSendMessage = false;
let demoStep = 0;
let pollInFlight = false;
let toastTimer = null;

// Logical pixel art canvas size (320 x 208 -> crisp 16-bit ratio)
const W = 320;
const H = 208;

// Desk & character anchor coordinates on the 320x208 map
const DESKS = {
  pm:        { x: 54,  y: 68,  chairX: 54,  chairY: 82,  label: 'PM',    accent: '#e07a38', hair: '#4a2b1c', shirt: '#e07a38', skin: '#f3c39b', hairStyle: 'bob' },
  architect: { x: 160, y: 68,  chairX: 160, chairY: 82,  label: 'ARCH',  accent: '#4f8a5b', hair: '#2a2b33', shirt: '#4f8a5b', skin: '#ecc09a', hairStyle: 'glasses' },
  design:    { x: 266, y: 68,  chairX: 266, chairY: 82,  label: 'UI/UX', accent: '#c85a82', hair: '#6b2d47', shirt: '#c85a82', skin: '#f6ccb0', hairStyle: 'bun' },
  frontend:  { x: 54,  y: 158, chairX: 54,  chairY: 172, label: 'FE',    accent: '#3b82b6', hair: '#2d3a4b', shirt: '#3b82b6', skin: '#f0be96', hairStyle: 'spiky' },
  backend:   { x: 160, y: 158, chairX: 160, chairY: 172, label: 'BE/DB', accent: '#2f7f7a', hair: '#3b2c20', shirt: '#2f7f7a', skin: '#e4b087', hairStyle: 'cap' },
  qa:        { x: 266, y: 158, chairX: 266, chairY: 172, label: 'QA',    accent: '#c9932b', hair: '#593318', shirt: '#c9932b', skin: '#f2c59f', hairStyle: 'ponytail' },
};

const MEETING_POS = { x: 160, y: 118 };

// Smooth animated sprite state per role
const sprites = {};
for (const [id, d] of Object.entries(DESKS)) {
  sprites[id] = {
    x: d.chairX,
    y: d.chairY,
    targetX: d.chairX,
    targetY: d.chairY,
    walking: false,
    dir: 1,
    blinkTimer: Math.random() * 200,
  };
}

// DOM Elements
const canvas = document.getElementById('officeCanvas');
const ctx = canvas.getContext('2d');
ctx.imageSmoothingEnabled = false;

const labelLayer = document.getElementById('labelLayer');
const bubbleLayer = document.getElementById('bubbleLayer');
const wsSelect = document.getElementById('wsSelect');
const demoBtn = document.getElementById('demoBtn');
const resetBtn = document.getElementById('resetBtn');
const ownerBar = document.getElementById('ownerBar');
const cmdRole = document.getElementById('cmdRole');
const cmdInput = document.getElementById('cmdInput');
const cmdSend = document.getElementById('cmdSend');
const teamGrid = document.getElementById('teamGrid');
const boardCount = document.getElementById('boardCount');
const newTaskTitle = document.getElementById('newTaskTitle');
const addTaskBtn = document.getElementById('addTaskBtn');
const taskList = document.getElementById('taskList');
const feedCount = document.getElementById('feedCount');
const feedList = document.getElementById('feedList');
const toastEl = document.getElementById('toast');

const ROLE_ORDER = ['pm', 'architect', 'design', 'frontend', 'backend', 'qa'];

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ---------------------------------------------------------------------------
// 2. Register MCP App Lifecycle Handlers BEFORE connect()
// ---------------------------------------------------------------------------

app.ontoolinput = () => {
  // Initial load indicator handled gracefully by canvas default state
};

app.ontoolresult = (result) => {
  if (result?.structuredContent?.office) {
    applySnapshot(result.structuredContent);
    if (result.structuredContent.focusRole) {
      selectedRole = result.structuredContent.focusRole;
      renderPanel();
    }
  }
};

app.onhostcontextchanged = (hostCtx) => {
  if (hostCtx?.theme) applyDocumentTheme(hostCtx.theme);
  if (hostCtx?.styles?.variables) applyHostStyleVariables(hostCtx.styles.variables);
};

async function initApp() {
  try {
    await app.connect();
    const hostCtx = app.getHostContext();
    if (hostCtx?.theme) applyDocumentTheme(hostCtx.theme);
    if (hostCtx?.styles?.variables) applyHostStyleVariables(hostCtx.styles.variables);

    const caps = app.getHostCapabilities() || {};
    canSendMessage = Boolean(caps.message);
    updateOwnerBarCapability();

    await pollState();
    setInterval(pollState, 1500);
  } catch (err) {
    console.error('MCP App connect failed:', err);
  }
}

function updateOwnerBarCapability() {
  if (canSendMessage) return;
  ownerBar.innerHTML =
    '<div class="owner-hint">Mode Global Sidebar — buka Pixel Office dari Side Pane chat untuk kirim perintah langsung ke tim.</div>';
}

async function pollState() {
  if (pollInFlight) return;
  pollInFlight = true;
  try {
    const res = await app.callServerTool({
      name: 'office_get_state',
      arguments: {},
    });
    if (res?.structuredContent?.office) {
      applySnapshot(res.structuredContent);
    }
  } catch {
    // ignore transient errors if view is closing
  } finally {
    pollInFlight = false;
  }
}

function applySnapshot(next) {
  snapshot = next;
  syncWorkspaceSelect();
  syncSpriteTargets();
  renderBubbles();
  renderPanel();
}

function syncWorkspaceSelect() {
  if (!snapshot) return;
  const mode = snapshot.selectedWorkspaceMode || 'auto';
  const list = snapshot.workspaces || [];
  const currentActive = snapshot.office?.name || 'General Office';
  const prevVal = wsSelect.value;

  const opts = [
    `<option value="auto">Auto: ${escapeHtml(currentActive)}</option>`,
    ...list.map(
      (w) =>
        `<option value="${escapeHtml(w.id)}">${escapeHtml(w.name)}${
          w.activeAgents > 0 ? ` (${w.activeAgents} aktif)` : ''
        }</option>`
    ),
  ];
  const html = opts.join('');
  if (wsSelect.dataset.lastHtml !== html) {
    wsSelect.innerHTML = html;
    wsSelect.dataset.lastHtml = html;
  }
  const desired = mode === 'auto' ? 'auto' : mode;
  if (prevVal !== desired) {
    wsSelect.value = desired;
  }
}

function syncSpriteTargets() {
  if (!snapshot?.office?.agents) return;
  for (const [id, agent] of Object.entries(snapshot.office.agents)) {
    const sp = sprites[id];
    const desk = DESKS[id];
    if (!sp || !desk) continue;

    if (agent.status === 'handoff' && agent.handoffTo && DESKS[agent.handoffTo]) {
      const targetDesk = DESKS[agent.handoffTo];
      // Walk halfway toward colleague or right next to their desk
      sp.targetX = Math.round((desk.chairX + targetDesk.chairX) / 2);
      sp.targetY = Math.round((desk.chairY + targetDesk.chairY) / 2) + (targetDesk.chairY > 120 ? -8 : 8);
    } else if (agent.status === 'needs_owner') {
      // Walk slightly toward center rug to catch Owner's eye
      sp.targetX = desk.chairX + (desk.chairX < 160 ? 12 : desk.chairX > 160 ? -12 : 0);
      sp.targetY = desk.chairY < 110 ? desk.chairY + 12 : desk.chairY - 12;
    } else {
      sp.targetX = desk.chairX;
      sp.targetY = desk.chairY;
    }
  }
}

// ---------------------------------------------------------------------------
// 3. UI Controls (Workspace Switcher, Demo, Reset, Owner Command, Tabs)
// ---------------------------------------------------------------------------

wsSelect.addEventListener('change', async () => {
  try {
    const res = await app.callServerTool({
      name: 'office_select_workspace',
      arguments: { workspace: wsSelect.value },
    });
    if (res?.structuredContent?.office) {
      applySnapshot(res.structuredContent);
      showToast(`Lantai: ${res.structuredContent.office.name}`);
    }
  } catch {
    showToast('Gagal ganti project');
  }
});

demoBtn.addEventListener('click', async () => {
  try {
    const args = { step: demoStep };
    if (snapshot?.activeWorkspaceId) args.workspace = snapshot.activeWorkspaceId;
    const res = await app.callServerTool({
      name: 'office_app_demo',
      arguments: args,
    });
    if (res?.isError) {
      showToast(`Demo error: ${res.content?.[0]?.text || 'unknown'}`);
      return;
    }
    demoStep = (demoStep + 1) % 5;
    if (res?.structuredContent?.office) {
      applySnapshot(res.structuredContent);
      showToast(`Simulasi tahap ${demoStep === 0 ? 5 : demoStep}/5`);
    }
  } catch (err) {
    showToast(`Simulasi gagal: ${err?.message || 'error'}`);
  }
});

resetBtn.addEventListener('click', async () => {
  try {
    const args = {};
    if (snapshot?.activeWorkspaceId) args.workspace = snapshot.activeWorkspaceId;
    const res = await app.callServerTool({
      name: 'office_app_reset',
      arguments: args,
    });
    if (res?.isError) {
      showToast(`Reset error: ${res.content?.[0]?.text || 'unknown'}`);
      return;
    }
    if (res?.structuredContent?.office) {
      applySnapshot(res.structuredContent);
      showToast('Kantor project di-reset bersih');
    }
  } catch (err) {
    showToast(`Reset gagal: ${err?.message || 'error'}`);
  }
});

async function sendOwnerCommand() {
  if (!canSendMessage) return;
  const text = cmdInput.value.trim();
  if (!text) return;
  const role = cmdRole.value;
  const roleLabel = cmdRole.options[cmdRole.selectedIndex]?.text || role;
  cmdInput.value = '';

  const prompt =
    role === 'pm'
      ? `[Pixel Office - Owner Command] Tolong kerjakan perintah ini menggunakan alur Pixel Office (mulai dari PM untuk breakdown & smart routing role yang dibutuhkan, update status tiap role secara live di Pixel Office): ${text}`
      : `[Pixel Office - Owner Command -> ${roleLabel}] Tolong kerjakan perintah ini dengan fokus pada role ${roleLabel} dan update statusnya di Pixel Office: ${text}`;

  try {
    await app.sendMessage({
      role: 'user',
      content: [{ type: 'text', text: prompt }],
    });
    showToast(`Perintah dikirim ke ${roleLabel}!`);
  } catch (err) {
    showToast('Gagal kirim perintah ke chat');
  }
}

cmdSend?.addEventListener('click', sendOwnerCommand);
cmdInput?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') sendOwnerCommand();
});

async function handleAddTask() {
  const title = newTaskTitle.value.trim();
  if (!title) return;
  newTaskTitle.value = '';
  try {
    const args = {
      action: 'create',
      title,
      assignee: selectedRole || 'pm',
      status: 'todo',
    };
    if (snapshot?.activeWorkspaceId) args.workspace = snapshot.activeWorkspaceId;
    const res = await app.callServerTool({
      name: 'office_app_add_task',
      arguments: args,
    });
    if (res?.structuredContent?.office) {
      applySnapshot(res.structuredContent);
      showToast('Tiket ditambahkan ke board');
    }
  } catch {
    showToast('Gagal menambah tiket');
  }
}

addTaskBtn?.addEventListener('click', handleAddTask);
newTaskTitle?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') handleAddTask();
});

// Click on canvas to select an office specialist
canvas.addEventListener('click', (e) => {
  const rect = canvas.getBoundingClientRect();
  // Map click accounting for object-fit: contain
  const scale = Math.min(rect.width / W, rect.height / H);
  const drawnW = W * scale;
  const drawnH = H * scale;
  const offsetX = (rect.width - drawnW) / 2;
  const offsetY = (rect.height - drawnH) / 2;
  const px = (e.clientX - rect.left - offsetX) / scale;
  const py = (e.clientY - rect.top - offsetY) / scale;

  let closest = null;
  let bestDist = 36;
  for (const [id, sp] of Object.entries(sprites)) {
    const dx = px - sp.x;
    const dy = py - (sp.y - 6);
    const dist = Math.hypot(dx, dy);
    if (dist < bestDist) {
      bestDist = dist;
      closest = id;
    }
  }
  if (closest) {
    selectedRole = closest;
    renderPanel();
    renderRoleLabels();
    renderBubbles();
  }
});

// ---------------------------------------------------------------------------
// 4. Unified Dashboard Rendering (Tim + Board + Log in one view)
// ---------------------------------------------------------------------------

function formatStatusLabel(st) {
  const map = {
    idle: 'Idle',
    thinking: 'Thinking',
    working: 'Working',
    handoff: 'Handoff',
    review: 'Review',
    done: 'Done',
    needs_owner: 'Need Owner!',
    error: 'Error',
  };
  return map[st] || st;
}

function renderPanel() {
  const office = snapshot?.office;
  if (!office) {
    teamGrid.innerHTML = '<div class="empty-note">Menghubungkan ke Pixel Office</div>';
    return;
  }

  // 1. Tim Kantor (fixed 6-role order so cards never jump around)
  const orderedAgents = ROLE_ORDER.map((id) => office.agents[id]).filter(Boolean);
  const teamHtml = orderedAgents
    .map((a) => {
      const isSel = a.id === selectedRole;
      return `
        <div class="agent-card ${isSel ? 'selected' : ''}" data-role="${escapeHtml(a.id)}">
          <div class="agent-top">
            <span class="agent-name">
              <span class="role-swatch" style="background:${escapeHtml(a.accent)}"></span>
              ${escapeHtml(a.name)}
            </span>
            <span class="status-pill st-${escapeHtml(a.status)}">${escapeHtml(formatStatusLabel(a.status))}</span>
          </div>
          <div class="agent-role-sub">${escapeHtml(a.title)}</div>
          <div class="agent-msg">${escapeHtml(a.message || 'Siap menerima tugas di meja')}</div>
          ${a.currentFile ? `<div class="agent-file">${escapeHtml(a.currentFile)}</div>` : ''}
        </div>
      `;
    })
    .join('');

  if (teamGrid.dataset.lastHtml !== teamHtml) {
    teamGrid.innerHTML = teamHtml;
    teamGrid.dataset.lastHtml = teamHtml;
    teamGrid.querySelectorAll('.agent-card').forEach((el) => {
      el.addEventListener('click', () => {
        selectedRole = el.dataset.role;
        teamGrid.dataset.lastHtml = '';
        renderPanel();
        renderRoleLabels();
        renderBubbles();
      });
    });
  }

  // 2. Board Tiket
  const tasks = office.tasks || [];
  const openCount = tasks.filter((t) => t.status !== 'done').length;
  boardCount.textContent = String(openCount);

  const taskHtml =
    tasks.length === 0
      ? '<div class="empty-note">Belum ada tiket di papan project ini. Tambah tiket atau beri perintah ke PM.</div>'
      : tasks
          .map(
            (t) => `
          <div class="task-item">
            <div class="task-meta">
              <div class="task-title">${escapeHtml(t.id)} · ${escapeHtml(t.title)}</div>
              ${t.description ? `<div class="task-desc">${escapeHtml(t.description)}</div>` : ''}
              <div class="task-sub">Assignee: ${escapeHtml((t.assignee || 'pm').toUpperCase())}</div>
            </div>
            <button class="task-badge tb-${escapeHtml(t.status)}" data-task-id="${escapeHtml(t.id)}" data-task-status="${escapeHtml(t.status)}" title="Klik untuk ganti status">
              ${escapeHtml(t.status.replace('_', ' '))}
            </button>
          </div>
        `
          )
          .join('');

  if (taskList.dataset.lastHtml !== taskHtml) {
    taskList.innerHTML = taskHtml;
    taskList.dataset.lastHtml = taskHtml;
    const cycle = ['todo', 'in_progress', 'review', 'done'];
    taskList.querySelectorAll('.task-badge').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const cur = btn.dataset.taskStatus;
        const nextSt = cycle[(cycle.indexOf(cur) + 1) % cycle.length];
        const args = {
          action: 'update',
          id: btn.dataset.taskId,
          status: nextSt,
        };
        if (snapshot?.activeWorkspaceId) args.workspace = snapshot.activeWorkspaceId;
        const res = await app.callServerTool({
          name: 'office_app_add_task',
          arguments: args,
        });
        if (res?.structuredContent?.office) applySnapshot(res.structuredContent);
      });
    });
  }

  // 3. Log Aktivitas
  const feed = (office.feed || []).slice(0, 20);
  feedCount.textContent = String(feed.length);

  const feedHtml =
    feed.length === 0
      ? '<div class="empty-note">Belum ada aktivitas di project ini.</div>'
      : feed
          .map((f) => {
            const t = f.ts
              ? new Date(f.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
              : '';
            return `<div class="feed-item ${escapeHtml(f.type)}"><span class="feed-time">${escapeHtml(t)}</span>${escapeHtml(f.text)}</div>`;
          })
          .join('');

  if (feedList.dataset.lastHtml !== feedHtml) {
    feedList.innerHTML = feedHtml;
    feedList.dataset.lastHtml = feedHtml;
  }
}

// ---------------------------------------------------------------------------
// 5. Sharp Retina Overlays (Role Nameplates & Speech Bubbles)
// ---------------------------------------------------------------------------

function getCanvasViewport() {
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  const scale = Math.min(rect.width / W, rect.height / H);
  const drawnW = W * scale;
  const drawnH = H * scale;
  return {
    rect,
    scale,
    offsetX: (rect.width - drawnW) / 2,
    offsetY: (rect.height - drawnH) / 2,
  };
}

function renderRoleLabels() {
  const vp = getCanvasViewport();
  if (!vp || !labelLayer) return;
  const { scale, offsetX, offsetY } = vp;
  const fontSize = Math.max(8, Math.min(13, Math.round(scale * 4.4)));
  const minWidth = Math.max(38, Math.round(scale * 31));

  labelLayer.innerHTML = ROLE_ORDER.map((id) => {
    const desk = DESKS[id];
    if (!desk) return '';
    const left = offsetX + desk.x * scale;
    const top = offsetY + (desk.chairY + 12) * scale;
    const isSel = id === selectedRole;
    return `<div class="role-tag ${isSel ? 'selected' : ''}" style="left:${left}px;top:${top}px;background:${desk.accent};font-size:${fontSize}px;min-width:${minWidth}px">${escapeHtml(desk.label)}</div>`;
  }).join('');
}

function renderBubbles() {
  const agents = snapshot?.office?.agents;
  if (!agents) {
    bubbleLayer.innerHTML = '';
    return;
  }

  const vp = getCanvasViewport();
  if (!vp) return;
  const { rect, scale, offsetX, offsetY } = vp;

  // Show bubbles for active agents (working/thinking/handoff/needs_owner/error) OR selected agent if it has a message
  const visible = Object.values(agents).filter((a) => {
    if (!a.message) return false;
    if (a.id === selectedRole) return true;
    return ['working', 'thinking', 'handoff', 'needs_owner', 'error', 'review'].includes(a.status);
  });

  // Cap simultaneous bubbles to 3 so the cozy office stays readable
  const prioritized = visible
    .sort((a, b) => {
      const score = (x) =>
        x.status === 'needs_owner' ? 5 : x.status === 'error' ? 4 : x.id === selectedRole ? 3 : x.status === 'working' ? 2 : 1;
      return score(b) - score(a);
    })
    .slice(0, 3);

  bubbleLayer.innerHTML = prioritized
    .map((a) => {
      const sp = sprites[a.id];
      if (!sp) return '';
      const left = offsetX + sp.x * scale;
      const top = offsetY + (sp.y - 24) * scale;
      return `<div class="speech-bubble ${escapeHtml(a.status)}" style="left:${Math.max(84, Math.min(rect.width - 84, left))}px;top:${Math.max(24, top)}px">${escapeHtml(a.message)}</div>`;
    })
    .join('');
}

// ---------------------------------------------------------------------------
// 6. Retro 16-bit Pixel Art Renderer (Stardew Valley / Game Dev Story Style)
// ---------------------------------------------------------------------------

function pxRect(x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function drawRoom(tick) {
  // 1. Warm Plaster Back Wall
  pxRect(0, 0, W, 38, '#ead7b7');
  pxRect(0, 28, W, 10, '#8d5b34'); // Wood wainscoting
  pxRect(0, 27, W, 2, '#623c1f');  // Trim
  pxRect(0, 37, W, 2, '#4d2d16');  // Baseboard shadow

  // 2. Cozy Parquet Wooden Floor (planks)
  pxRect(0, 39, W, H - 39, '#c79763');
  for (let y = 39; y < H; y += 8) {
    pxRect(0, y, W, 1, '#b17f4d');
    const offset = ((y / 8) % 2) * 16;
    for (let x = offset; x < W; x += 32) {
      pxRect(x, y, 1, 8, '#b58452');
      // Subtle warm highlight
      pxRect(x + 2, y + 2, 10, 1, '#d3a572');
    }
  }

  // 3. Sunlit Pixel Windows (left & right)
  drawWindow(20, 5, tick);
  drawWindow(264, 5, tick);

  // 4. Wall Whiteboard / Kanban Board (center wall)
  pxRect(114, 5, 92, 24, '#5e391e'); // Frame
  pxRect(116, 7, 88, 20, '#faf5e8'); // Board surface
  // Tiny colorful sticky notes on whiteboard
  const tasks = snapshot?.office?.tasks || [];
  const noteColors = ['#f6c85f', '#7bc47f', '#6cb4ee', '#ee8572'];
  const noteCount = Math.min(8, Math.max(4, tasks.length));
  for (let i = 0; i < noteCount; i++) {
    const nx = 120 + (i % 4) * 20;
    const ny = 10 + Math.floor(i / 4) * 8;
    const col = tasks[i]?.status === 'done' ? '#7bc47f' : noteColors[i % noteColors.length];
    pxRect(nx, ny, 14, 5, col);
    pxRect(nx + 2, ny + 2, 8, 1, 'rgba(0,0,0,0.2)');
  }
  // Project plaque under whiteboard
  pxRect(130, 29, 60, 7, '#4a2b16');
  pxRect(131, 30, 58, 5, '#d9a441');

  // 5. Wall Clock
  pxRect(90, 9, 12, 12, '#5e391e');
  pxRect(91, 10, 10, 10, '#fff9eb');
  pxRect(95, 12, 1, 4, '#2c1d13');
  pxRect(95, 15, 4, 1, '#c94a3f');

  // 6. Potted Plants (Stardew cozy greenery)
  drawPlant(6, 30);
  drawPlant(302, 30);
  drawPlant(6, 186);
  drawPlant(302, 186);

  // 7. Center Woven Rug & Round Meeting Table
  pxRect(116, 98, 88, 36, '#9c4a3b');
  pxRect(118, 100, 84, 32, '#c86d51');
  pxRect(122, 104, 76, 24, '#e2a36b');
  pxRect(126, 107, 68, 18, '#c86d51');
  // Meeting table
  pxRect(143, 111, 34, 14, '#5a361d');
  pxRect(144, 108, 32, 13, '#8b5732');
  pxRect(146, 109, 28, 9, '#a66d42');
  // Tiny coffee mug & notebook on meeting table
  pxRect(150, 111, 4, 4, '#fff8eb');
  pxRect(162, 111, 8, 5, '#f2e4c4');
  pxRect(164, 112, 4, 1, '#5a8bbd');

  // 8. Left Coffee Corner (with animated steam!)
  pxRect(8, 102, 22, 20, '#5a361d');
  pxRect(9, 103, 20, 12, '#8b5732');
  pxRect(12, 97, 10, 8, '#3d3a38'); // Espresso machine
  pxRect(14, 99, 6, 4, '#6b6560');
  pxRect(15, 104, 4, 3, '#fff');    // Cup
  const steamOffset = Math.floor(tick / 14) % 3;
  pxRect(16, 94 - steamOffset, 1, 2, 'rgba(255,255,255,0.75)');
  pxRect(18, 92 - ((steamOffset + 1) % 3), 1, 2, 'rgba(255,255,255,0.6)');

  // 9. Right Mini Server Rack (blinking LEDs!)
  pxRect(292, 98, 20, 28, '#2d333b');
  pxRect(294, 100, 16, 24, '#3d4652');
  for (let i = 0; i < 4; i++) {
    pxRect(295, 102 + i * 5, 14, 3, '#222830');
    const blink = (Math.floor(tick / 12) + i) % 3 === 0;
    pxRect(297, 103 + i * 5, 2, 1, blink ? '#5ee37a' : '#2a5c35');
    pxRect(301, 103 + i * 5, 2, 1, i === 2 && !blink ? '#f6b93b' : '#4a3d1c');
  }
}

function drawWindow(x, y, tick) {
  pxRect(x, y, 34, 22, '#623c1f');
  pxRect(x + 2, y + 2, 30, 18, '#8ecae6'); // Daylight sky
  // Drifting pixel cloud
  const cx = x + 4 + (Math.floor(tick / 28) % 18);
  pxRect(cx, y + 6, 9, 3, '#fffef9');
  pxRect(cx + 2, y + 4, 5, 2, '#fffef9');
  // Distant greenery
  pxRect(x + 2, y + 15, 30, 5, '#68a357');
  pxRect(x + 6, y + 12, 8, 4, '#4f8a4b');
  // Window mullions
  pxRect(x + 16, y + 2, 2, 18, '#623c1f');
  pxRect(x + 2, y + 11, 30, 2, '#623c1f');
}

function drawPlant(x, y) {
  pxRect(x + 2, y + 8, 8, 7, '#b35c37');
  pxRect(x + 1, y + 7, 10, 2, '#cc6e45');
  pxRect(x + 2, y + 2, 8, 6, '#3e7a47');
  pxRect(x, y + 4, 4, 4, '#569c5b');
  pxRect(x + 8, y + 3, 4, 4, '#569c5b');
  pxRect(x + 4, y, 4, 4, '#6cb86e');
}

function drawDesk(id, desk, agent, tick) {
  const x = desk.x - 26;
  const y = desk.y - 12;
  const isWorking = agent && ['working', 'thinking', 'review'].includes(agent.status);
  const isError = agent && agent.status === 'error';
  const isSel = id === selectedRole;

  // Selection floor glow
  if (isSel) {
    pxRect(x - 3, y - 2, 58, 38, 'rgba(255, 217, 102, 0.25)');
    ctx.strokeStyle = '#ffcf56';
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 2.5, y - 1.5, 57, 37);
  }

  // Desk shadow
  pxRect(x + 2, y + 18, 50, 4, 'rgba(44, 24, 10, 0.28)');

  // Wooden Desk Top & Front
  pxRect(x, y, 52, 17, '#5a351c');
  pxRect(x + 1, y + 1, 50, 12, '#9e683c');
  pxRect(x + 2, y + 2, 48, 9, '#b57b4a');
  pxRect(x + 1, y + 13, 50, 4, '#7a4b29');

  // Desk Monitor(s)
  const monX = desk.x - 10;
  const monY = y - 6;
  pxRect(monX, monY, 20, 13, '#2d2a2e'); // Bezel
  pxRect(monX + 8, monY + 13, 4, 2, '#4a464d'); // Stand
  pxRect(monX + 5, monY + 15, 10, 1, '#3b373d');

  // Screen content (live!)
  const screenBg = isError ? '#9e2620' : isWorking ? '#1f3b4d' : '#323c45';
  pxRect(monX + 2, monY + 2, 16, 9, screenBg);
  if (isWorking) {
    const lineShift = Math.floor(tick / 8) % 3;
    const codeColor = id === 'design' ? '#f28cb1' : id === 'backend' ? '#6be585' : id === 'qa' ? '#ffd166' : '#70d6ff';
    pxRect(monX + 3, monY + 3 + lineShift, 10, 1, codeColor);
    pxRect(monX + 3, monY + 5 + ((lineShift + 1) % 3), 13, 1, '#fff3d1');
    pxRect(monX + 3, monY + 7, 7, 1, codeColor);
  } else if (isError) {
    pxRect(monX + 8, monY + 3, 2, 4, '#fff');
    pxRect(monX + 8, monY + 8, 2, 1, '#fff');
  } else {
    pxRect(monX + 4, monY + 5, 12, 1, '#556573');
  }

  // Role-specific desk props!
  if (id === 'pm') {
    pxRect(x + 4, y + 4, 8, 6, '#f6c85f'); // Sticky pad
    pxRect(x + 40, y + 5, 5, 5, '#fff8eb'); // Mug
  } else if (id === 'architect') {
    pxRect(x + 3, y + 3, 10, 7, '#3b6ea5'); // Blueprint roll
    pxRect(x + 5, y + 5, 6, 1, '#d6ecfa');
  } else if (id === 'design') {
    pxRect(x + 39, y + 4, 9, 6, '#433e47'); // Drawing tablet
    pxRect(x + 4, y + 5, 3, 3, '#ff6b6b');
    pxRect(x + 8, y + 5, 3, 3, '#ffd93d');
  } else if (id === 'frontend') {
    // Second mini monitor
    pxRect(x + 37, y - 3, 11, 9, '#2d2a2e');
    pxRect(x + 38, y - 2, 9, 6, isWorking ? '#4ea8de' : '#3a4652');
  } else if (id === 'backend') {
    pxRect(x + 4, y + 3, 7, 7, '#2a6f6b'); // DB cylinder prop
    pxRect(x + 4, y + 3, 7, 2, '#52b2aa');
  } else if (id === 'qa') {
    pxRect(x + 39, y + 3, 8, 7, '#fffdf5'); // Checklist clipboard
    pxRect(x + 41, y + 5, 4, 1, '#4f8a5b');
    pxRect(x + 41, y + 7, 4, 1, '#4f8a5b');
  }

  // Chair back behind desk
  pxRect(desk.chairX - 7, desk.chairY - 2, 14, 9, '#4c3322');
  pxRect(desk.chairX - 6, desk.chairY - 1, 12, 6, '#6e4a31');
}

function drawCharacter(id, desk, sp, agent, tick) {
  const status = agent?.status || 'idle';
  const isWorking = status === 'working';
  const isThinking = status === 'thinking';
  const isDone = status === 'done';
  const isNeedOwner = status === 'needs_owner';
  const isError = status === 'error';

  // Bob animation (walking, typing, or gentle breathing)
  let bobY = 0;
  if (sp.walking) {
    bobY = Math.sin(tick * 0.45) > 0 ? -1 : 0;
  } else if (isWorking) {
    bobY = Math.floor(tick / 8) % 2 === 0 ? -1 : 0;
  } else if (isDone || isNeedOwner) {
    bobY = Math.sin(tick * 0.25) > 0.3 ? -2 : 0;
  } else {
    bobY = Math.floor(tick / 36) % 2 === 0 ? 0 : 1;
  }

  const cx = Math.round(sp.x);
  const cy = Math.round(sp.y + bobY);

  // Ground shadow
  pxRect(cx - 6, Math.round(sp.y) + 5, 12, 3, 'rgba(38, 22, 10, 0.32)');

  // Legs (animated when walking)
  const step = sp.walking ? (Math.floor(tick / 6) % 2 === 0 ? 1 : -1) : 0;
  pxRect(cx - 4, cy + 2 + step, 3, 4, '#363b47');
  pxRect(cx + 1, cy + 2 - step, 3, 4, '#363b47');

  // Torso / Outfit
  pxRect(cx - 5, cy - 6, 10, 9, '#2b1d14'); // Outline
  pxRect(cx - 4, cy - 5, 8, 7, desk.shirt);
  // Shirt highlight
  pxRect(cx - 3, cy - 5, 3, 6, 'rgba(255,255,255,0.16)');

  // Arms (typing moves hands up/down rapidly!)
  const armOffsetL = isWorking ? (Math.floor(tick / 5) % 2 === 0 ? -2 : 0) : 0;
  const armOffsetR = isWorking ? (Math.floor(tick / 5) % 2 === 0 ? 0 : -2) : 0;
  pxRect(cx - 7, cy - 4 + armOffsetL, 2, 5, desk.shirt);
  pxRect(cx - 7, cy + armOffsetL, 2, 2, desk.skin);
  pxRect(cx + 5, cy - 4 + armOffsetR, 2, 5, desk.shirt);
  pxRect(cx + 5, cy + armOffsetR, 2, 2, desk.skin);

  // Head (classic 16-bit chibi proportion)
  pxRect(cx - 6, cy - 16, 12, 11, '#2b1d14'); // Outline
  pxRect(cx - 5, cy - 15, 10, 9, desk.skin);

  // Hair styles per specialist
  pxRect(cx - 5, cy - 16, 10, 4, desk.hair);
  if (desk.hairStyle === 'bun') {
    pxRect(cx - 2, cy - 19, 4, 3, desk.hair);
    pxRect(cx - 6, cy - 14, 2, 5, desk.hair);
    pxRect(cx + 4, cy - 14, 2, 5, desk.hair);
  } else if (desk.hairStyle === 'bob') {
    pxRect(cx - 6, cy - 14, 2, 6, desk.hair);
    pxRect(cx + 4, cy - 14, 2, 6, desk.hair);
  } else if (desk.hairStyle === 'spiky') {
    pxRect(cx - 4, cy - 18, 2, 2, desk.hair);
    pxRect(cx, cy - 18, 3, 2, desk.hair);
    pxRect(cx + 3, cy - 17, 2, 2, desk.hair);
  } else if (desk.hairStyle === 'cap') {
    pxRect(cx - 6, cy - 17, 12, 3, '#1f5452');
    pxRect(cx - 4, cy - 18, 8, 2, '#2f7f7a');
  } else if (desk.hairStyle === 'ponytail') {
    pxRect(cx + 5, cy - 14, 3, 6, desk.hair);
  }

  // Eyes (with occasional blink!)
  const blinking = (tick + Math.floor(sp.blinkTimer)) % 180 < 6;
  if (!blinking) {
    pxRect(cx - 3, cy - 11, 2, 2, '#24170f');
    pxRect(cx + 1, cy - 11, 2, 2, '#24170f');
  } else {
    pxRect(cx - 3, cy - 10, 2, 1, '#24170f');
    pxRect(cx + 1, cy - 10, 2, 1, '#24170f');
  }

  // Glasses for Architect
  if (desk.hairStyle === 'glasses') {
    pxRect(cx - 4, cy - 12, 4, 3, 'rgba(130, 200, 240, 0.35)');
    pxRect(cx, cy - 12, 4, 3, 'rgba(130, 200, 240, 0.35)');
    pxRect(cx - 1, cy - 11, 2, 1, '#2a2b33');
  }

  // Blush cheeks (cozy 16-bit touch)
  pxRect(cx - 4, cy - 9, 1, 1, '#e8958a');
  pxRect(cx + 3, cy - 9, 1, 1, '#e8958a');

  // Floating pixel envelope when handing off!
  if (status === 'handoff') {
    pxRect(cx + 6, cy - 12, 7, 5, '#fffdf5');
    pxRect(cx + 7, cy - 11, 5, 1, '#e07a38');
  }

  // Floating Status Emote Icon above head!
  const iconY = cy - 24 + (Math.floor(tick / 12) % 2);
  if (isNeedOwner) {
    // RPG Quest Exclamation Marker!
    pxRect(cx - 4, iconY - 3, 9, 9, '#5e3100');
    pxRect(cx - 3, iconY - 2, 7, 7, '#ffcf33');
    pxRect(cx, iconY - 1, 1, 3, '#5e3100');
    pxRect(cx, iconY + 3, 1, 1, '#5e3100');
  } else if (isError) {
    pxRect(cx - 4, iconY - 3, 9, 9, '#69120c');
    pxRect(cx - 3, iconY - 2, 7, 7, '#f0544f');
    pxRect(cx, iconY - 1, 1, 3, '#fff');
    pxRect(cx, iconY + 3, 1, 1, '#fff');
  } else if (isThinking) {
    // 3 animated thinking dots
    pxRect(cx - 6, iconY - 1, 13, 6, '#3c2414');
    pxRect(cx - 5, iconY, 11, 4, '#fffdf5');
    const dotPhase = Math.floor(tick / 10) % 3;
    for (let i = 0; i < 3; i++) {
      pxRect(cx - 3 + i * 3, iconY + (i === dotPhase ? 1 : 2), 1, 1, '#543185');
    }
  } else if (isWorking) {
    // Tiny animated sparkle / typing indicator
    const s = Math.floor(tick / 8) % 2;
    pxRect(cx - 1, iconY + s, 3, 1, '#5ee37a');
    pxRect(cx, iconY - 1 + s, 1, 3, '#5ee37a');
  } else if (isDone) {
    // Green checkmark badge
    pxRect(cx - 4, iconY - 2, 8, 8, '#1d5c2e');
    pxRect(cx - 3, iconY - 1, 6, 6, '#6be585');
    pxRect(cx - 2, iconY + 2, 2, 1, '#1d5c2e');
    pxRect(cx, iconY + 1, 2, 1, '#1d5c2e');
    pxRect(cx + 1, iconY, 1, 1, '#1d5c2e');
  }
}

function drawHandoffBeams(tick) {
  const agents = snapshot?.office?.agents;
  if (!agents) return;
  for (const a of Object.values(agents)) {
    if (a.status === 'handoff' && a.handoffTo && DESKS[a.id] && DESKS[a.handoffTo]) {
      const from = sprites[a.id];
      const to = sprites[a.handoffTo];
      ctx.save();
      ctx.strokeStyle = '#ffcf56';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 3]);
      ctx.lineDashOffset = -(tick * 0.4);
      ctx.beginPath();
      ctx.moveTo(from.x, from.y - 6);
      ctx.lineTo(to.x, to.y - 6);
      ctx.stroke();
      ctx.restore();
    }
  }
}

// ---------------------------------------------------------------------------
// 7. Animation Loop (60fps smooth walking + 16-bit sprite frames)
// ---------------------------------------------------------------------------

let tick = 0;
let lastBubbleSync = 0;

function stepAnimation() {
  tick++;

  let anyMoved = false;
  for (const sp of Object.values(sprites)) {
    const dx = sp.targetX - sp.x;
    const dy = sp.targetY - sp.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 0.8) {
      const speed = 0.85;
      sp.x += (dx / dist) * speed;
      sp.y += (dy / dist) * speed;
      sp.walking = true;
      anyMoved = true;
    } else {
      sp.x = sp.targetX;
      sp.y = sp.targetY;
      sp.walking = false;
    }
  }

  // Render full 16-bit scene
  drawRoom(tick);
  drawHandoffBeams(tick);

  // Draw top row desks + characters, then bottom row desks + characters for proper depth sorting
  const agents = snapshot?.office?.agents || {};
  const topIds = ['pm', 'architect', 'design'];
  const bottomIds = ['frontend', 'backend', 'qa'];

  for (const id of topIds) drawDesk(id, DESKS[id], agents[id], tick);
  for (const id of topIds) drawCharacter(id, DESKS[id], sprites[id], agents[id], tick);

  for (const id of bottomIds) drawDesk(id, DESKS[id], agents[id], tick);
  for (const id of bottomIds) drawCharacter(id, DESKS[id], sprites[id], agents[id], tick);

  if (anyMoved && tick - lastBubbleSync > 4) {
    lastBubbleSync = tick;
    renderBubbles();
  }

  requestAnimationFrame(stepAnimation);
}

function syncOverlays() {
  renderRoleLabels();
  renderBubbles();
}

window.addEventListener('resize', syncOverlays);
if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(syncOverlays).observe(canvas);
}

renderRoleLabels();
requestAnimationFrame(stepAnimation);
initApp();
