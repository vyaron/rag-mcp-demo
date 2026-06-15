import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { MongoClient } from "mongodb";
import OpenAI from "openai";
import "dotenv/config";

const MONGO_URI = process.env.MONGO_URI;
if (!MONGO_URI) throw new Error("Missing MONGO_URI env var");
if (!process.env.OPENAI_API_KEY) throw new Error("Missing OPENAI_API_KEY env var");

const mongo = new MongoClient(MONGO_URI);
const openai = new OpenAI();

// ── MCP server setup ──────────────────────────────────────────────────────────

const server = new Server(
  { name: "book-rag", version: "1.0.0" },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: "search_book",
      description:
        "Search the book for passages relevant to a question or topic. " +
        "Returns the top matching excerpts with relevance scores.",
      inputSchema: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "The question or topic to search for",
          },
          topK: {
            type: "number",
            description: "How many passages to return (default: 3, max: 10)",
          },
        },
        required: ["query"],
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  if (req.params.name !== "search_book") {
    throw new Error(`Unknown tool: ${req.params.name}`);
  }

  const { query, topK = 3 } = req.params.arguments as {
    query: string;
    topK?: number;
  };

  // Embed the query with the same model used during ingestion
  const embRes = await openai.embeddings.create({
    model: "text-embedding-3-small",
    input: query,
  });
  const queryVector = embRes.data[0].embedding;

  // Atlas Vector Search — requires an index named "book_vector_index"
  // on the `embedding` field (see README for index definition)
  const col = mongo.db("rag_demo").collection("book_chunks");
  const results = await col
    .aggregate([
      {
        $vectorSearch: {
          index: "book_vector_index",
          path: "embedding",
          queryVector,
          numCandidates: Math.max(topK * 10, 50),
          limit: Math.min(topK, 10),
        },
      },
      {
        $project: {
          text: 1,
          chunkIndex: 1,
          score: { $meta: "vectorSearchScore" },
        },
      },
    ])
    .toArray();

  if (results.length === 0) {
    return {
      content: [{ type: "text", text: "No relevant passages found in the book." }],
    };
  }

  const formatted = results
    .map(
      (r, i) =>
        `[Passage ${i + 1} · chunk #${r.chunkIndex} · score ${(r.score as number).toFixed(3)}]\n${r.text}`
    )
    .join("\n\n---\n\n");

  return {
    content: [{ type: "text", text: formatted }],
  };
});

// ── Start ─────────────────────────────────────────────────────────────────────

async function main() {
  await mongo.connect();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // MCP servers communicate over stdio — no console.log after this point
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
