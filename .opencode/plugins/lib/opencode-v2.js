/**
 * OpenCode 2 adapter: runs the V1 hook set of bdb-aos.js on the V2 plugin context.
 * Translation only; every gate, memory and A2A decision stays in the V1 hooks.
 */

const TOOLS = { shell: 'bash', subagent: 'task' };
const EVENTS = {
  'session.deleted': 'session.deleted',
  'session.compaction.ended': 'session.compacted',
  'session.execution.succeeded': 'session.idle',
  'permission.asked': 'permission.updated',
};
// Tools an agent can use to type into a session. V2 has no origin on a prompt, so a GO or gogate command sent this way would look human.
const PROMPT_TOOL = /(?:^|[._])session[._](?:prompt|create|command)$/i;

const textOf = (m) => (typeof m?.text === 'string' ? m.text : (Array.isArray(m?.content) ? m.content : []).filter((p) => p?.type === 'text').map((p) => p.text).join('\n'));

// V2 message -> the V1 { info, parts } shape the hooks read. Only type "user" is a human turn; synthetic is its own type.
export function toV1Message(m) {
  const role = m.type === 'assistant' ? 'assistant' : m.type === 'user' || m.type === 'synthetic' ? 'user' : m.type;
  return {
    info: { id: m.id, role, time: m.time },
    parts: [{ type: 'text', text: textOf(m), ...(m.type === 'synthetic' ? { synthetic: true } : {}), ...(m.metadata ? { metadata: m.metadata } : {}) }],
  };
}

function v1Client(ctx) {
  return {
    session: {
      get: async ({ path }) => ({ data: await ctx.session.get({ sessionID: path.id }) }),
      messages: async ({ path }) => {
        const list = (await ctx.session.context({ sessionID: path.id })).map(toV1Message);
        // V1 links an answer to its question through parentID; V2 only has the order.
        let asked;
        for (const m of list) { if (m.info.role === 'user') asked = m.info.id; else if (m.info.role === 'assistant') m.info.parentID = asked; }
        return { data: list };
      },
      // Every caller in the plugin sends plugin-written text: synthetic, never a prompt.
      prompt: async ({ path, body }) => {
        const part = body.parts.find((p) => p.synthetic) ?? body.parts[0];
        const res = await ctx.session.synthetic({ sessionID: path.id, text: part.text, metadata: part.metadata, ...(body.noReply ? { resume: false } : {}) });
        return { data: { info: { parentID: res?.id } } };
      },
    },
  };
}

export async function setupV2(ctx, plugin, { isGateText = () => false } = {}) {
  const hooks = await plugin({ directory: ctx.location.directory, client: v1Client(ctx) });
  const inject = new Map(); // sessionID -> texts for the next model step

  await ctx.session.hook('prompt', async (e) => {
    const parts = [{ type: 'text', text: e.prompt.text, ...(e.metadata ? { metadata: e.metadata } : {}) }];
    const out = { message: { id: e.messageID }, parts };
    await hooks['chat.message']({ sessionID: e.sessionID, messageID: e.messageID }, out);
    const added = out.parts.filter((p) => p.synthetic).map((p) => p.text);
    if (added.length) inject.set(e.sessionID, added);
  });
  await ctx.session.hook('experimental.step', (e) => {
    for (const text of inject.get(e.sessionID) ?? []) e.messages.push({ text, metadata: { aos_context: true } });
    inject.delete(e.sessionID);
  });

  await ctx.tool.hook('execute.before', async (e) => {
    const input = e.input && typeof e.input === 'object' ? e.input : {};
    if (PROMPT_TOOL.test(e.tool) && Object.values(input).some((v) => typeof v === 'string' && isGateText(v))) {
      throw new Error('Blocked by BDB go-gate: a GO or gogate command must be typed by the human; an agent cannot send one to a session.');
    }
    const args = typeof input.path === 'string' ? { ...input, filePath: input.path } : input;
    await hooks['tool.execute.before']({ tool: TOOLS[e.tool] ?? e.tool, sessionID: e.sessionID, callID: e.id }, { args });
  });
  await ctx.tool.hook('execute.after', (e) => hooks['tool.execute.after']({ tool: TOOLS[e.tool] ?? e.tool, sessionID: e.sessionID, callID: e.id }));

  const stop = new AbortController();
  void (async () => {
    try {
      for await (const ev of ctx.event.subscribe({ signal: stop.signal })) {
        const d = ev.data ?? {};
        if (ev.type === 'session.created') {
          await hooks.event({ event: { type: 'session.created', properties: { info: { ...d, id: d.sessionID } } } });
        } else if (EVENTS[ev.type]) {
          await hooks.event({ event: { type: EVENTS[ev.type], properties: { ...d, info: { id: d.sessionID } } } });
        }
      }
    } catch (e) { if (!stop.signal.aborted) console.error(`[bdb-aos] event stream ended: ${e?.message}`); }
  })();
  return () => stop.abort();
}
