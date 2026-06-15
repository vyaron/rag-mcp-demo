// npm run query -- "what does the author say about courage"           # Atlas
// npm run query -- "what does the author say about courage" --local   # cosine fallback

import { MongoClient } from "mongodb";
import OpenAI from "openai";
import "dotenv/config";

const MONGO_URI = process.env.MONGO_URI;
if (!MONGO_URI) throw new Error("Missing MONGO_URI env var");
if (!process.env.OPENAI_API_KEY) throw new Error("Missing OPENAI_API_KEY env var");

const args = process.argv.slice(2);
const localMode = args.includes("--local");
const query = args.filter((a) => a !== "--local").join(" ");

if (!query) {
  console.error('Usage: npm run query -- "your question here" [--local]');
  console.error("  --local  skip Atlas Vector Search, use in-process cosine similarity");
  process.exit(1);
}

const TOP_K = 3;

const cosineSim = (a: number[], b: number[]) => {
  const dot = a.reduce((sum, v, i) => sum + v * b[i], 0);
  const magA = Math.sqrt(a.reduce((sum, v) => sum + v * v, 0));
  const magB = Math.sqrt(b.reduce((sum, v) => sum + v * v, 0));
  return dot / (magA * magB);
};

async function main() {
  const mongo = new MongoClient(MONGO_URI as string);
  const openai = new OpenAI();

  await mongo.connect();

  console.log(`\nQuery: "${query}" ${localMode ? "[local mode]" : "[Atlas mode]"}\n`);

  const embRes = await openai.embeddings.create({
    model: "text-embedding-3-small",
    input: query,
  });
  const queryVector = embRes.data[0].embedding;

  const col = mongo.db("rag_demo").collection("book_chunks");

  let results: { text: string; chunkIndex: number; score: number }[];

  if (localMode) {
    const allDocs = await col
      .find({}, { projection: { text: 1, embedding: 1, chunkIndex: 1 } })
      .toArray();

    results = allDocs
      .map((doc) => ({
        text: doc.text as string,
        chunkIndex: doc.chunkIndex as number,
        score: cosineSim(queryVector, doc.embedding as number[]),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, TOP_K);
  } else {
    results = await col
      .aggregate([
        {
          $vectorSearch: {
            index: "book_vector_index",
            path: "embedding",
            queryVector,
            numCandidates: TOP_K * 10,
            limit: TOP_K,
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
      .toArray() as { text: string; chunkIndex: number; score: number }[];
  }

  if (results.length === 0) {
    console.log("No relevant passages found.");
    await mongo.close();
    return;
  }

  for (const [i, r] of results.entries()) {
    console.log(`── Passage ${i + 1}  (chunk #${r.chunkIndex}, score: ${r.score.toFixed(3)}) ${"─".repeat(30)}`);
    console.log(r.text);
    console.log();
  }

  await mongo.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});