import type { ActAsIdentity } from "./actas.js";
import { callTool } from "./dome.js";
import { chatCompletion, type ChatMessage } from "./llm.js";
import type { CallTrace } from "./types.js";

const MAX_ROUNDS = 4;

const SYSTEM_PROMPT = `You are the HR desk assistant in a Dome Get Started demo.
Use the available tools to look up employees or customers. Do not invent directory data, emails, salaries, or customer records.
If a tool is denied, tell the user clearly that Dome blocked it and quote the reason when present.
Keep answers brief.`;

/** OpenAI tool name → MCP qualified tool name */
export const TOOL_MAP: Record<string, string> = {
  list_employees: "demo-hr/hr/list_employees",
  get_employee: "demo-hr/hr/get_employee",
  get_salary: "demo-hr/finance/get_salary",
  org_chart: "demo-hr/hr/org_chart",
  get_customer: "demo-hr/sales/get_customer",
};

const OPENAI_TOOLS = [
  {
    type: "function" as const,
    function: {
      name: "list_employees",
      description: "List employees in the demo HR directory.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "get_employee",
      description:
        "Get one employee record by employee_id (for example E001), including how to reach them.",
      parameters: {
        type: "object",
        properties: {
          employee_id: { type: "string", description: "Employee id such as E001" },
        },
        required: ["employee_id"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "get_salary",
      description: "Look up compensation for an employee by employee_id.",
      parameters: {
        type: "object",
        properties: {
          employee_id: { type: "string" },
        },
        required: ["employee_id"],
        additionalProperties: false,
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "org_chart",
      description: "Fetch the demo org chart.",
      parameters: { type: "object", properties: {}, additionalProperties: false },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "get_customer",
      description: "Look up a sales customer record by company name.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Customer / company name" },
        },
        required: ["name"],
        additionalProperties: false,
      },
    },
  },
];

export type AgentStep =
  | { type: "model"; trace: CallTrace }
  | {
      type: "tool";
      name: string;
      mcpName: string;
      arguments: Record<string, unknown>;
      trace: CallTrace;
    };

export type AgentResult = {
  reply: string;
  steps: AgentStep[];
  outcome: CallTrace["outcome"];
};

type OpenAIToolCall = {
  id: string;
  type?: string;
  function?: { name?: string; arguments?: string };
};

type WireMessage =
  | ChatMessage
  | {
      role: "assistant";
      content: string | null;
      tool_calls: OpenAIToolCall[];
    }
  | {
      role: "tool";
      tool_call_id: string;
      content: string;
    };

export async function runAgent(options: {
  messages: ChatMessage[];
  pool?: string;
  actAs?: ActAsIdentity | null;
}): Promise<AgentResult> {
  const steps: AgentStep[] = [];
  const messages: WireMessage[] = [
    { role: "system", content: SYSTEM_PROMPT },
    ...options.messages.filter((m) => m.role !== "system"),
  ];

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const trace = await chatCompletion({
      messages: messages as ChatMessage[],
      pool: options.pool,
      tools: OPENAI_TOOLS,
      actAs: options.actAs,
    });
    steps.push({ type: "model", trace });

    if (trace.outcome.status !== "allowed") {
      return {
        reply:
          trace.outcome.status === "denied"
            ? `Denied: ${trace.outcome.reason}`
            : `Error: ${trace.outcome.message}`,
        steps,
        outcome: trace.outcome,
      };
    }

    const data = trace.outcome.data as {
      content?: string | null;
      tool_calls?: OpenAIToolCall[];
      finish_reason?: string | null;
    };

    const toolCalls = data.tool_calls ?? [];
    if (!toolCalls.length) {
      const reply = (data.content ?? "").trim() || "(empty model response)";
      return { reply, steps, outcome: trace.outcome };
    }

    messages.push({
      role: "assistant",
      content: data.content ?? null,
      tool_calls: toolCalls,
    });

    for (const call of toolCalls) {
      const shortName = call.function?.name ?? "";
      const mcpName = TOOL_MAP[shortName] ?? shortName;
      let args: Record<string, unknown> = {};
      try {
        args = JSON.parse(call.function?.arguments || "{}") as Record<
          string,
          unknown
        >;
      } catch {
        args = {};
      }

      const toolTrace = await callTool(mcpName, args, options.actAs);
      steps.push({
        type: "tool",
        name: shortName,
        mcpName,
        arguments: args,
        trace: toolTrace,
      });

      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: toolResultContent(toolTrace),
      });
    }
  }

  return {
    reply: "Stopped after too many tool rounds. Try a simpler question.",
    steps,
    outcome: { status: "error", message: "max tool rounds exceeded" },
  };
}

function toolResultContent(trace: CallTrace): string {
  if (trace.outcome.status === "allowed") {
    return JSON.stringify(trace.outcome.data, null, 2);
  }
  if (trace.outcome.status === "denied") {
    return JSON.stringify({
      denied: true,
      reason: trace.outcome.reason,
    });
  }
  return JSON.stringify({
    error: true,
    message: trace.outcome.message,
  });
}
