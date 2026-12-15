#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { OfficeStore, resolveDataDir, ROLES } from './store.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const APP_URI = 'ui://pixel-office/app.html';
const DEFAULT_HTML_PATH = path.resolve(__dirname, '..', 'ui', 'dist', 'app.html');
const dataDir = resolveDataDir(process.argv);
const store = new OfficeStore(dataDir);

function loadAppHtml() {
  const htmlPath = process.env.PIXEL_OFFICE_APP_HTML || DEFAULT_HTML_PATH;
  try {
    return fs.readFileSync(htmlPath, 'utf8');
  } catch (err) {
    return `<!doctype html><html><body style="font-family:monospace;padding:16px;background:#2b1e16;color:#f7e7ce"><h3>Pixel Office UI belum ter-build</h3><p>${String(err.message)}</p></body></html>`;
  }
}

const roleEnum = z.enum(['pm', 'architect', 'design', 'frontend', 'backend', 'qa']);
const statusEnum = z.enum(['idle', 'thinking', 'working', 'handoff', 'review', 'done', 'needs_owner', 'error']);
const taskStatusEnum = z.enum(['todo', 'in_progress', 'review', 'done']);

const server = new McpServer({
  name: 'pixel-office',
  version: '0.1.0',
});

// UI Resource served as MCP App
server.registerResource(
  'pixel_office_app',
  APP_URI,
  {
    title: 'Pixel Office 16-bit Virtual Office',
    description: 'Retro 16-bit virtual office visualizing PM, Architect, Design, Frontend, Backend/DB, and QA AI agents per project.',
    mimeType: 'text/html;profile=mcp-app',
    _meta: {
      ui: {
        prefersBorder: false,
      },
    },
  },
  async () => ({
    contents: [
      {
        uri: APP_URI,
        mimeType: 'text/html;profile=mcp-app',
        text: loadAppHtml(),
        _meta: {
          ui: {
            prefersBorder: false,
          },
        },
      },
    ],
  })
);

// 1. Primary entrypoint tool (Side Pane + Sidebar + Model callable)
server.registerTool(
  'open_office',
  {
    title: 'Pixel Office',
    description:
      'Open or refresh the Retro 16-bit Pixel Office panel showing the 6 AI team roles (PM, Research/Architect, UI/Design, Frontend, Backend/DB, QA), task board, and live activity isolated per project workspace.',
    inputSchema: {
      workspace: z
        .string()
        .optional()
        .describe('Absolute path of the current project workspace to isolate office state per project.'),
      focusRole: roleEnum.optional().describe('Optional role to highlight when opening the office.'),
      announcement: z.string().optional().describe('Optional brief owner/PM announcement shown on the office feed.'),
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'Pixel Office' },
          { type: 'global', title: 'Pixel Office' },
        ],
      },
    },
  },
  async (args = {}) => {
    if (args.workspace || args.announcement) {
      store.mutate((state) => {
        const ws = store.ensureWorkspace(state, args.workspace || state.activeWorkspaceId);
        if (args.announcement) {
          store.pushFeed(ws, {
            role: args.focusRole || 'pm',
            type: 'owner',
            text: args.announcement,
          });
        }
      });
    }
    const snapshot = store.getSnapshot(args.workspace);
    const activeSummary = Object.values(snapshot.office.agents)
      .map((a) => `${a.roleShort}:${a.status}${a.message ? `(${a.message})` : ''}`)
      .join(', ');
    return {
      content: [
        {
          type: 'text',
          text: `Pixel Office opened for project "${snapshot.office.name}". Team status: ${activeSummary}`,
        },
      ],
      structuredContent: {
        ...snapshot,
        focusRole: args.focusRole || null,
      },
    };
  }
);

// 2. Model tool: update a role's live status & speech bubble
server.registerTool(
  'office_update_agent',
  {
    title: 'Update Office Agent Status',
    description:
      'Update the live visual status, animation, and speech bubble of one of the 6 Pixel Office specialists (pm, architect, design, frontend, backend, qa) in the current project workspace.',
    inputSchema: {
      role: roleEnum.describe('Role ID: pm, architect, design, frontend, backend, or qa'),
      status: statusEnum.describe('Visual state: idle, thinking, working, handoff, review, done, needs_owner, or error'),
      message: z.string().describe('Short live status message for the character speech bubble (max ~80 chars)'),
      workspace: z.string().optional().describe('Current project workspace absolute path for per-project isolation'),
      currentTaskId: z.string().optional().describe('Optional task ID this role is working on'),
      currentFile: z.string().optional().describe('Optional filename currently being edited or inspected'),
      handoffTo: roleEnum.optional().describe('If status is handoff, target role ID the character walks toward'),
    },
  },
  async (args) => {
    const { workspace, agent } = store.updateAgent({
      workspace: args.workspace,
      role: args.role,
      status: args.status,
      message: args.message,
      currentTaskId: args.currentTaskId,
      currentFile: args.currentFile,
      handoffTo: args.handoffTo,
    });
    return {
      content: [
        {
          type: 'text',
          text: `[${workspace.name}] ${agent.name} (${agent.roleShort}) -> ${agent.status}: "${agent.message}"`,
        },
      ],
      structuredContent: {
        workspaceId: workspace.id,
        agent,
      },
    };
  }
);

// 3. Model tool: handoff between roles (animates walking + updates both roles + task)
server.registerTool(
  'office_handoff',
  {
    title: 'Handoff Work Between Roles',
    description:
      'Perform a visual handoff from one office specialist to the next (e.g. pm -> architect, architect -> backend, frontend -> qa). Animates the character walking to the colleague desk and updates the activity feed.',
    inputSchema: {
      fromRole: roleEnum.describe('Role finishing its stage'),
      toRole: roleEnum.describe('Next role receiving the work'),
      summary: z.string().describe('Concise handoff summary shown in speech bubbles and office feed'),
      taskId: z.string().optional().describe('Optional task ID being handed off'),
      workspace: z.string().optional().describe('Current project workspace absolute path'),
    },
  },
  async (args) => {
    const { workspace, sender, receiver } = store.handoff({
      workspace: args.workspace,
      fromRole: args.fromRole,
      toRole: args.toRole,
      summary: args.summary,
      taskId: args.taskId,
    });
    return {
      content: [
        {
          type: 'text',
          text: `[${workspace.name}] Handoff ${sender.name} (${sender.roleShort}) -> ${receiver.name} (${receiver.roleShort}): ${args.summary}`,
        },
      ],
      structuredContent: {
        workspaceId: workspace.id,
        sender,
        receiver,
      },
    };
  }
);

// 4. Model tool: manage project Kanban tasks
server.registerTool(
  'office_manage_task',
  {
    title: 'Manage Office Task Ticket',
    description:
      'Create, update, move, or delete a task ticket on the Pixel Office whiteboard for the current project workspace.',
    inputSchema: {
      action: z.enum(['create', 'update', 'delete']).default('create'),
      id: z.string().optional().describe('Task ID (required for update/delete, optional for create)'),
      title: z.string().optional().describe('Short ticket title'),
      description: z.string().optional().describe('Brief ticket details or acceptance criteria'),
      assignee: roleEnum.optional().describe('Assigned specialist role'),
      status: taskStatusEnum.optional().describe('Kanban column: todo, in_progress, review, done'),
      priority: z.enum(['low', 'normal', 'high']).optional(),
      workspace: z.string().optional().describe('Current project workspace absolute path'),
    },
  },
  async (args) => {
    const res = store.manageTask(args);
    return {
      content: [
        {
          type: 'text',
          text: res.deleted
            ? `Deleted task ${res.deleted}`
            : `[${res.workspace.name}] Task ${res.task.id} (${res.task.status}, ${res.task.assignee}): ${res.task.title}`,
        },
      ],
      structuredContent: res,
    };
  }
);

// --- App-only tools (called exclusively by the Pixel Office UI, hidden from model) ---

server.registerTool(
  'office_get_state',
  {
    title: 'Get Pixel Office State',
    description: 'App-only polling endpoint returning current workspace office state and workspace list.',
    inputSchema: {
      workspace: z.string().optional(),
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async (args = {}) => {
    const snapshot = store.getSnapshot(args.workspace);
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: snapshot,
    };
  }
);

server.registerTool(
  'office_select_workspace',
  {
    title: 'Select Office Workspace Floor',
    description: 'App-only tool to switch displayed project floor (or auto-follow active project).',
    inputSchema: {
      workspace: z.string().optional(),
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async (args = {}) => {
    store.setSelectedWorkspace(args.workspace || 'auto');
    const snapshot = store.getSnapshot(args.workspace === 'auto' ? undefined : args.workspace);
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: snapshot,
    };
  }
);

server.registerTool(
  'office_app_add_task',
  {
    title: 'Add Task From Office UI',
    description: 'App-only tool allowing Owner to add or toggle a task directly from the office whiteboard.',
    inputSchema: {
      workspace: z.string().optional(),
      action: z.enum(['create', 'update', 'delete']).default('create'),
      id: z.string().optional(),
      title: z.string().optional(),
      assignee: roleEnum.optional(),
      status: taskStatusEnum.optional(),
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async (args = {}) => {
    store.manageTask(args);
    const snapshot = store.getSnapshot(args.workspace);
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: snapshot,
    };
  }
);

server.registerTool(
  'office_app_reset',
  {
    title: 'Reset Current Project Office',
    description: 'App-only tool to clear completed tasks and reset agents to idle for a fresh start in the current project.',
    inputSchema: {
      workspace: z.string().optional(),
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async (args = {}) => {
    store.resetWorkspace(args.workspace);
    const snapshot = store.getSnapshot(args.workspace);
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: snapshot,
    };
  }
);

server.registerTool(
  'office_app_demo',
  {
    title: 'Trigger Demo Simulation',
    description: 'App-only tool to run a quick visual demo showing all 6 roles working and handing off in the current workspace.',
    inputSchema: {
      workspace: z.string().optional(),
      step: z.number().optional(),
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async (args = {}) => {
    const ws = args.workspace;
    const step = args.step ?? 0;
    const steps = [
      () => {
        store.manageTask({ workspace: ws, action: 'create', id: 'DEMO-1', title: 'Auth & Dashboard Fullstack', assignee: 'pm', status: 'in_progress', priority: 'high' });
        store.updateAgent({ workspace: ws, role: 'pm', status: 'working', message: 'Memecah brief Owner jadi tiket...', currentTaskId: 'DEMO-1' });
        store.updateAgent({ workspace: ws, role: 'architect', status: 'thinking', message: 'Menyiapkan skema DB & API...', logFeed: false });
      },
      () => {
        store.handoff({ workspace: ws, fromRole: 'pm', toRole: 'architect', summary: 'Riset stack & skema users table', taskId: 'DEMO-1' });
        store.updateAgent({ workspace: ws, role: 'design', status: 'working', message: 'Wireframe login & navbar 16-bit', logFeed: false });
      },
      () => {
        store.handoff({ workspace: ws, fromRole: 'architect', toRole: 'backend', summary: 'API /auth + migrasi PostgreSQL', taskId: 'DEMO-1' });
        store.handoff({ workspace: ws, fromRole: 'design', toRole: 'frontend', summary: 'Implementasi UI & form state', taskId: 'DEMO-1' });
      },
      () => {
        store.handoff({ workspace: ws, fromRole: 'backend', toRole: 'qa', summary: 'Verifikasi API & test suite', taskId: 'DEMO-1' });
        store.updateAgent({ workspace: ws, role: 'frontend', status: 'done', message: 'Komponen UI siap dites!' });
      },
      () => {
        store.manageTask({ workspace: ws, action: 'update', id: 'DEMO-1', assignee: 'qa', status: 'done' });
        store.updateAgent({ workspace: ws, role: 'qa', status: 'done', message: 'Semua 14 test PASS! Siap lapor Owner.' });
        store.updateAgent({ workspace: ws, role: 'pm', status: 'needs_owner', message: 'Fitur selesai! Silakan review Owner.' });
        for (const r of ROLES) {
          if (!['qa', 'pm'].includes(r.id)) {
            store.updateAgent({ workspace: ws, role: r.id, status: 'idle', message: '', logFeed: false });
          }
        }
      },
    ];
    const fn = steps[step % steps.length];
    fn();
    const snapshot = store.getSnapshot(ws);
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: snapshot,
    };
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
