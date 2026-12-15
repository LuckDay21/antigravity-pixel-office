#!/usr/bin/env node
import path from 'node:path';
import { OfficeStore, resolveDataDir, VALID_ROLE_IDS } from './store.mjs';

function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      data += chunk;
    });
    process.stdin.on('end', () => resolve(data));
    process.stdin.on('error', () => resolve(data));
  });
}

function shortBase(filePath) {
  if (!filePath || typeof filePath !== 'string') return '';
  return path.basename(filePath);
}

function inferRoleFromText(text = '') {
  const s = String(text).toLowerCase();
  if (/\b(qa|tester|test|verify|verification|bug|audit|lint|playwright|vitest|jest|pytest)\b/.test(s)) return 'qa';
  if (/\b(design|designer|ui\/ux|ux|figma|canva|wireframe|style|css|theme|mockup)\b/.test(s)) return 'design';
  if (/\b(frontend|front-end|react|vue|svelte|next|tailwind|component|page|dom|browser)\b/.test(s)) return 'frontend';
  if (/\b(backend|back-end|api|server|database|db|sql|prisma|migration|schema|postgres|mongo|auth|endpoint)\b/.test(s)) return 'backend';
  if (/\b(architect|research|explore|plan|investigate|analyzer|doc|spec|diagram)\b/.test(s)) return 'architect';
  if (/\b(pm|product|manager|coordinator|lead|triage|owner)\b/.test(s)) return 'pm';
  return null;
}

function inferRoleFromFile(filePath = '') {
  const f = String(filePath).toLowerCase();
  if (!f) return null;
  if (/\.(test|spec)\.[jt]sx?$|\b(__tests__|tests|cypress|playwright|e2e)\b|_test\.(go|py)$/.test(f)) return 'qa';
  if (/\.(css|scss|sass|less|svg|fig)$|\b(tokens|theme|styles|design)\b/.test(f)) return 'design';
  if (/\.(tsx|jsx|vue|svelte|html)$|\b(components|pages|views|hooks|frontend|client|ui)\b/.test(f)) return 'frontend';
  if (/\.(sql|prisma|go|rs|java|rb|php)$|\b(migrations|schema|models|controllers|routes|api|server|backend|db|database)\b/.test(f)) return 'backend';
  if (/\.(md|txt|json|ya?ml|toml)$/.test(f)) return 'architect';
  return 'frontend';
}

function inferActivityFromTool(toolCall) {
  const name = String(toolCall?.name || '').toLowerCase();
  const args = toolCall?.args || {};

  // Do not overwrite explicit pixel-office MCP tool updates
  if (name.includes('office_') || name.includes('open_office')) {
    return null;
  }

  // Subagent invocation -> activate the matched specialist role!
  if (name === 'invoke_subagent') {
    const roleHint = args.Role || args.role || args.TypeName || args.Prompt || '';
    const inferred = inferRoleFromText(roleHint) || 'architect';
    const label = args.Role || args.TypeName || 'subagent';
    return {
      role: inferred,
      status: 'working',
      message: `Mengerjakan tugas: ${String(label).slice(0, 120)}`,
      file: null,
    };
  }

  // File write / edit
  if (name.includes('edit_file') || name.includes('write_file') || name.includes('replace')) {
    const targetPath = args.Path || args.path || args.TargetFile || '';
    const role = inferRoleFromFile(targetPath) || 'frontend';
    const base = shortBase(targetPath);
    return {
      role,
      status: 'working',
      message: base ? `Mengedit ${base}` : 'Menulis kode...',
      file: base || null,
    };
  }

  // File read / search / web research
  if (name.includes('read_file') || name.includes('view_file') || name.includes('grep') || name.includes('find') || name.includes('search')) {
    const targetPath = args.Path || args.path || args.query || '';
    const base = targetPath.includes('/') ? shortBase(targetPath) : String(targetPath).slice(0, 110);
    return {
      role: 'architect',
      status: 'thinking',
      message: base ? `Riset & baca: ${base}` : 'Menganalisis codebase',
      file: targetPath.includes('/') ? base : null,
    };
  }

  // Terminal commands -> QA for tests/lint/build, Backend for DB/migrations, Frontend for dev/ui
  if (name === 'run_command') {
    const cmd = String(args.CommandLine || args.command || '').trim();
    const label = String(args.toolSummary || cmd.split('\n')[0] || 'command').trim().slice(0, 110);
    if (/\b(test|vitest|jest|pytest|playwright|cypress|lint|eslint|tsc|typecheck|check|audit)\b/i.test(cmd)) {
      return { role: 'qa', status: 'working', message: `Menjalankan: ${label}`, file: null };
    }
    if (/\b(prisma|drizzle|migrate|psql|sqlite|mongo|docker|curl|uvicorn|go run|cargo)\b/i.test(cmd)) {
      return { role: 'backend', status: 'working', message: `Backend CLI: ${label}`, file: null };
    }
    if (/\b(vite|next|storybook|tailwind|npm run build|pnpm build)\b/i.test(cmd)) {
      return { role: 'frontend', status: 'working', message: `Build UI: ${label}`, file: null };
    }
    return { role: 'backend', status: 'working', message: `Menjalankan: ${label}`, file: null };
  }

  // Design tools (Figma / Canva)
  if (name.includes('figma') || name.includes('canva') || name.includes('image')) {
    return { role: 'design', status: 'working', message: `Desain visual (${name.slice(0, 32)})`, file: null };
  }

  // Planning / checklist updates -> PM
  if (name === 'update_steps' || name === 'update_focus' || name === 'ask_question') {
    const msg =
      name === 'ask_question'
        ? 'Menunggu keputusan Owner'
        : String(args.focus || 'Menyusun rencana tim').slice(0, 140);
    return {
      role: 'pm',
      status: name === 'ask_question' ? 'needs_owner' : 'working',
      message: msg,
      file: null,
    };
  }

  return null;
}

async function main() {
  const raw = await readStdin();
  let payload = {};
  try {
    if (raw.trim()) payload = JSON.parse(raw);
  } catch {
    process.stdout.write('{}');
    return;
  }

  try {
    const dataDir = resolveDataDir(process.argv);
    const store = new OfficeStore(dataDir);
    const workspace =
      (Array.isArray(payload.workspacePaths) && payload.workspacePaths[0]) ||
      payload.cwd ||
      'default';
    const conversationId = payload.conversationId || null;
    const eventName = payload.hookEventName || '';

    if (eventName === 'SessionStart') {
      store.mutate((state) => {
        const ws = store.ensureWorkspace(state, workspace, conversationId);
        ws.agents.pm.status = 'idle';
        ws.agents.pm.message = 'Siap menerima perintah Owner!';
        ws.agents.pm.updatedAt = new Date().toISOString();
      });
    } else if (eventName === 'PreInvocation') {
      const userText = String(payload.lastUserInput || '').trim();
      if (userText && payload.invocationNum <= 1) {
        const preview = userText.replace(/\s+/g, ' ').slice(0, 140);
        store.updateAgent({
          workspace,
          conversationId,
          role: 'pm',
          status: 'thinking',
          message: `Membaca brief: "${preview}"`,
          logFeed: true,
        });
      }
    } else if (eventName === 'PostToolUse') {
      const activity = inferActivityFromTool(payload.toolCall);
      if (activity && VALID_ROLE_IDS.has(activity.role)) {
        const hasError = Boolean(payload.error);
        store.updateAgent({
          workspace,
          conversationId,
          role: activity.role,
          status: hasError ? 'error' : activity.status,
          message: hasError ? `Error: ${String(payload.error).slice(0, 68)}` : activity.message,
          currentFile: activity.file,
          lastTool: payload.toolCall?.name || null,
          logFeed: true,
        });
      }
    } else if (eventName === 'Stop') {
      store.mutate((state) => {
        const ws = store.ensureWorkspace(state, workspace, conversationId);
        const nowIso = new Date().toISOString();
        const reason = String(payload.terminationReason || '');
        const isErr = reason === 'ERROR' || Boolean(payload.error);
        for (const agent of Object.values(ws.agents)) {
          if (agent.status === 'needs_owner') continue;
          if (['working', 'thinking', 'handoff'].includes(agent.status)) {
            agent.status = isErr ? 'error' : 'done';
            agent.handoffTo = null;
            if (!isErr && !agent.message) {
              agent.message = 'Tugas selesai!';
            }
            agent.updatedAt = nowIso;
          }
        }
        if (ws.agents.pm.status === 'idle' || ws.agents.pm.status === 'done') {
          ws.agents.pm.status = isErr ? 'error' : 'idle';
          ws.agents.pm.message = isErr ? 'Ada kendala, cek log.' : 'Selesai! Menunggu arahan berikutnya.';
          ws.agents.pm.updatedAt = nowIso;
        }
      });
    }
  } catch {
    // Hooks must never fail or block the agent loop
  }

  // Always return passive empty JSON so hooks never interfere with permissions or execution
  process.stdout.write('{}');
}

main();
