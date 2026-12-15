import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ROLES = [
  {
    id: 'pm',
    name: 'Mika',
    title: 'Product Manager',
    roleShort: 'PM',
    accent: '#e07a38',
    deskZone: 'pm',
  },
  {
    id: 'architect',
    name: 'Raka',
    title: 'Research & Architect',
    roleShort: 'ARCH',
    accent: '#4f8a5b',
    deskZone: 'architect',
  },
  {
    id: 'design',
    name: 'Sora',
    title: 'UI / Design',
    roleShort: 'UI/UX',
    accent: '#c85a82',
    deskZone: 'design',
  },
  {
    id: 'frontend',
    name: 'Kiko',
    title: 'Frontend Dev',
    roleShort: 'FE',
    accent: '#3b82b6',
    deskZone: 'frontend',
  },
  {
    id: 'backend',
    name: 'Bima',
    title: 'Backend & DB',
    roleShort: 'BE/DB',
    accent: '#2f7f7a',
    deskZone: 'backend',
  },
  {
    id: 'qa',
    name: 'Tessa',
    title: 'QA Engineer',
    roleShort: 'QA',
    accent: '#c9932b',
    deskZone: 'qa',
  },
];

export const VALID_ROLE_IDS = new Set(ROLES.map((r) => r.id));

export const VALID_STATUSES = new Set([
  'idle',
  'thinking',
  'working',
  'handoff',
  'review',
  'done',
  'needs_owner',
  'error',
]);

export function resolveDataDir(argv = process.argv) {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--data_dir=')) {
      const val = arg.slice('--data_dir='.length).trim();
      if (val) return val;
    } else if (arg === '--data_dir' && argv[i + 1]) {
      return argv[i + 1].trim();
    }
  }
  if (process.env.PLUGIN_DATA && process.env.PLUGIN_DATA.trim()) {
    return process.env.PLUGIN_DATA.trim();
  }
  return path.join(os.homedir(), '.gemini', 'antigravity', 'plugin_data', 'pixel-office');
}

export function normalizeWorkspacePath(ws) {
  if (!ws || typeof ws !== 'string') return 'default';
  const trimmed = ws.trim();
  if (!trimmed) return 'default';
  const cleaned = trimmed.replace(/^file:\/\//, '').replace(/\/+$/, '');
  return cleaned || '/';
}

export function workspaceLabel(wsKey) {
  if (!wsKey || wsKey === 'default') return 'General Office';
  const base = path.basename(wsKey);
  return base || wsKey;
}

function createInitialAgents(nowIso) {
  const map = {};
  for (const r of ROLES) {
    map[r.id] = {
      id: r.id,
      name: r.name,
      title: r.title,
      roleShort: r.roleShort,
      accent: r.accent,
      status: 'idle',
      message: '',
      currentTaskId: null,
      currentFile: null,
      handoffTo: null,
      lastTool: null,
      updatedAt: nowIso,
    };
  }
  return map;
}

export function createWorkspaceState(wsKey) {
  const nowIso = new Date().toISOString();
  return {
    id: wsKey,
    name: workspaceLabel(wsKey),
    lastActiveAt: nowIso,
    lastConversationId: null,
    agents: createInitialAgents(nowIso),
    tasks: [],
    feed: [
      {
        id: `evt_${Date.now()}_init`,
        ts: nowIso,
        role: 'pm',
        type: 'status',
        text: `Kantor siap untuk project ${workspaceLabel(wsKey)}!`,
        fromRole: null,
        toRole: null,
        conversationId: null,
      },
    ],
  };
}

function createInitialStore() {
  return {
    version: 1,
    activeWorkspaceId: 'default',
    selectedWorkspaceMode: 'auto', // 'auto' follows most recently active workspace
    workspaces: {
      default: createWorkspaceState('default'),
    },
  };
}

export class OfficeStore {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.statePath = path.join(dataDir, 'office-state.json');
    fs.mkdirSync(this.dataDir, { recursive: true });
  }

  readRaw() {
    try {
      if (!fs.existsSync(this.statePath)) {
        return createInitialStore();
      }
      const raw = fs.readFileSync(this.statePath, 'utf8');
      if (!raw.trim()) return createInitialStore();
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || !parsed.workspaces) {
        return createInitialStore();
      }
      // Ensure every workspace has all 6 roles
      for (const [k, ws] of Object.entries(parsed.workspaces)) {
        if (!ws.agents) ws.agents = createInitialAgents(new Date().toISOString());
        for (const r of ROLES) {
          if (!ws.agents[r.id]) {
            ws.agents[r.id] = {
              id: r.id,
              name: r.name,
              title: r.title,
              roleShort: r.roleShort,
              accent: r.accent,
              status: 'idle',
              message: '',
              currentTaskId: null,
              currentFile: null,
              handoffTo: null,
              lastTool: null,
              updatedAt: new Date().toISOString(),
            };
          }
        }
        if (!Array.isArray(ws.tasks)) ws.tasks = [];
        if (!Array.isArray(ws.feed)) ws.feed = [];
        if (!ws.name) ws.name = workspaceLabel(k);
      }
      return parsed;
    } catch {
      return createInitialStore();
    }
  }

  writeRaw(state) {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const tmpPath = `${this.statePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmpPath, this.statePath);
  }

  mutate(fn) {
    const state = this.readRaw();
    const result = fn(state);
    this.pruneWorkspaces(state);
    this.writeRaw(state);
    return result;
  }

  pruneWorkspaces(state) {
    const keys = Object.keys(state.workspaces);
    if (keys.length <= 25) return;
    keys
      .filter((k) => k !== 'default' && k !== state.activeWorkspaceId)
      .sort((a, b) => {
        const ta = state.workspaces[a]?.lastActiveAt || '';
        const tb = state.workspaces[b]?.lastActiveAt || '';
        return ta.localeCompare(tb);
      })
      .slice(0, keys.length - 25)
      .forEach((k) => delete state.workspaces[k]);
  }

  ensureWorkspace(state, rawWorkspace, conversationId = null) {
    const wsKey = normalizeWorkspacePath(rawWorkspace);
    if (!state.workspaces[wsKey]) {
      state.workspaces[wsKey] = createWorkspaceState(wsKey);
    }
    const ws = state.workspaces[wsKey];
    ws.lastActiveAt = new Date().toISOString();
    if (conversationId) {
      ws.lastConversationId = conversationId;
    }
    if (wsKey !== 'default' || !state.activeWorkspaceId) {
      state.activeWorkspaceId = wsKey;
    }
    return ws;
  }

  pushFeed(ws, entry) {
    ws.feed.unshift({
      id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      ts: new Date().toISOString(),
      role: entry.role || 'pm',
      type: entry.type || 'status',
      text: String(entry.text || '').slice(0, 360),
      fromRole: entry.fromRole || null,
      toRole: entry.toRole || null,
      conversationId: entry.conversationId || ws.lastConversationId || null,
    });
    if (ws.feed.length > 50) {
      ws.feed = ws.feed.slice(0, 50);
    }
  }

  updateAgent({
    workspace,
    conversationId,
    role,
    status,
    message,
    currentTaskId,
    currentFile,
    handoffTo,
    lastTool,
    logFeed = true,
  }) {
    const roleId = VALID_ROLE_IDS.has(role) ? role : 'pm';
    const nextStatus = VALID_STATUSES.has(status) ? status : 'working';
    return this.mutate((state) => {
      const ws = this.ensureWorkspace(state, workspace, conversationId);
      const agent = ws.agents[roleId];
      const nowIso = new Date().toISOString();
      agent.status = nextStatus;
      if (message !== undefined && message !== null) {
        agent.message = String(message).slice(0, 240);
      }
      if (currentTaskId !== undefined) agent.currentTaskId = currentTaskId;
      if (currentFile !== undefined) agent.currentFile = currentFile;
      agent.handoffTo = handoffTo && VALID_ROLE_IDS.has(handoffTo) ? handoffTo : null;
      if (lastTool !== undefined) agent.lastTool = lastTool;
      agent.updatedAt = nowIso;

      if (logFeed && message) {
        this.pushFeed(ws, {
          role: roleId,
          type: nextStatus === 'error' ? 'error' : nextStatus === 'handoff' ? 'handoff' : 'status',
          text: `${agent.name} (${agent.roleShort}): ${message}`,
          toRole: agent.handoffTo,
          conversationId,
        });
      }
      return { workspace: ws, agent };
    });
  }

  handoff({ workspace, conversationId, fromRole, toRole, summary, taskId }) {
    const fromId = VALID_ROLE_IDS.has(fromRole) ? fromRole : 'pm';
    const toId = VALID_ROLE_IDS.has(toRole) ? toRole : 'frontend';
    return this.mutate((state) => {
      const ws = this.ensureWorkspace(state, workspace, conversationId);
      const nowIso = new Date().toISOString();
      const sender = ws.agents[fromId];
      const receiver = ws.agents[toId];
      const shortSummary = String(summary || 'Lanjut tahap berikutnya').slice(0, 200);

      sender.status = 'handoff';
      sender.handoffTo = toId;
      sender.message = `Handoff -> ${receiver.roleShort}: ${shortSummary}`.slice(0, 240);
      sender.updatedAt = nowIso;

      receiver.status = 'working';
      receiver.handoffTo = null;
      receiver.message = shortSummary;
      if (taskId) receiver.currentTaskId = taskId;
      receiver.updatedAt = nowIso;

      if (taskId) {
        const task = ws.tasks.find((t) => t.id === taskId);
        if (task) {
          task.assignee = toId;
          if (task.status === 'todo') task.status = 'in_progress';
          if (toId === 'qa') task.status = 'review';
          task.updatedAt = nowIso;
        }
      }

      this.pushFeed(ws, {
        role: fromId,
        fromRole: fromId,
        toRole: toId,
        type: 'handoff',
        text: `${sender.name} (${sender.roleShort}) -> ${receiver.name} (${receiver.roleShort}): ${shortSummary}`,
        conversationId,
      });

      return { workspace: ws, sender, receiver };
    });
  }

  manageTask({ workspace, conversationId, action = 'create', id, title, description, assignee, status, priority }) {
    return this.mutate((state) => {
      const ws = this.ensureWorkspace(state, workspace, conversationId);
      const nowIso = new Date().toISOString();
      const validAssignee = assignee && VALID_ROLE_IDS.has(assignee) ? assignee : 'pm';
      const validTaskStatus = ['todo', 'in_progress', 'review', 'done'].includes(status) ? status : 'todo';

      if (action === 'delete' && id) {
        ws.tasks = ws.tasks.filter((t) => t.id !== id);
        return { workspace: ws, deleted: id };
      }

      if (action === 'update' && id) {
        const existing = ws.tasks.find((t) => t.id === id);
        if (existing) {
          if (title) existing.title = String(title).slice(0, 200);
          if (description !== undefined) existing.description = String(description).slice(0, 500);
          if (assignee && VALID_ROLE_IDS.has(assignee)) existing.assignee = assignee;
          if (status && ['todo', 'in_progress', 'review', 'done'].includes(status)) existing.status = status;
          if (priority) existing.priority = priority;
          existing.updatedAt = nowIso;
          this.pushFeed(ws, {
            role: existing.assignee,
            type: 'task',
            text: `Tiket [${existing.status.toUpperCase()}]: ${existing.title}`,
            conversationId,
          });
          return { workspace: ws, task: existing };
        }
      }

      // Create new task
      const task = {
        id: id || `T-${(ws.tasks.length + 1).toString().padStart(2, '0')}`,
        title: String(title || 'New Task').slice(0, 200),
        description: String(description || '').slice(0, 500),
        assignee: validAssignee,
        status: validTaskStatus,
        priority: priority || 'normal',
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      ws.tasks.unshift(task);
      if (ws.tasks.length > 40) ws.tasks = ws.tasks.slice(0, 40);

      this.pushFeed(ws, {
        role: validAssignee,
        type: 'task',
        text: `Tiket baru ${task.id} (${validAssignee.toUpperCase()}): ${task.title}`,
        conversationId,
      });

      return { workspace: ws, task };
    });
  }

  resetWorkspace(rawWorkspace) {
    return this.mutate((state) => {
      const wsKey = rawWorkspace ? normalizeWorkspacePath(rawWorkspace) : state.activeWorkspaceId || 'default';
      state.workspaces[wsKey] = createWorkspaceState(wsKey);
      return state.workspaces[wsKey];
    });
  }

  setSelectedWorkspace(wsId) {
    return this.mutate((state) => {
      if (!wsId || wsId === 'auto') {
        state.selectedWorkspaceMode = 'auto';
      } else {
        const key = normalizeWorkspacePath(wsId);
        if (state.workspaces[key]) {
          state.selectedWorkspaceMode = key;
        }
      }
      return state;
    });
  }

  getSnapshot(requestedWorkspace) {
    const state = this.readRaw();
    const workspaceList = Object.values(state.workspaces)
      .map((w) => ({
        id: w.id,
        name: w.name,
        lastActiveAt: w.lastActiveAt,
        activeAgents: Object.values(w.agents).filter((a) => !['idle', 'done'].includes(a.status)).length,
        openTasks: (w.tasks || []).filter((t) => t.status !== 'done').length,
      }))
      .sort((a, b) => (b.lastActiveAt || '').localeCompare(a.lastActiveAt || ''));

    let targetId = requestedWorkspace ? normalizeWorkspacePath(requestedWorkspace) : null;
    if (!targetId || !state.workspaces[targetId]) {
      if (state.selectedWorkspaceMode && state.selectedWorkspaceMode !== 'auto' && state.workspaces[state.selectedWorkspaceMode]) {
        targetId = state.selectedWorkspaceMode;
      } else if (state.activeWorkspaceId && state.workspaces[state.activeWorkspaceId]) {
        targetId = state.activeWorkspaceId;
      } else {
        targetId = workspaceList[0]?.id || 'default';
      }
    }

    const activeWs = state.workspaces[targetId] || createWorkspaceState('default');
    return {
      selectedWorkspaceMode: state.selectedWorkspaceMode || 'auto',
      activeWorkspaceId: activeWs.id,
      workspaces: workspaceList,
      office: activeWs,
      roles: ROLES,
      serverTime: new Date().toISOString(),
    };
  }
}
