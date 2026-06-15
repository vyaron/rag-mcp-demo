import { MongoClient } from "mongodb";
import OpenAI from "openai";
import fs from "fs";
import "dotenv/config";

const MONGO_URI = process.env.MONGO_URI;
const BOOK_PATH = process.env.BOOK_PATH ?? "./books/TheArtOfWar.txt";
const CHUNK_SIZE = 500; // characters — tune this up/down to taste

if (!MONGO_URI) throw new Error("Missing MONGO_URI env var");
if (!process.env.OPENAI_API_KEY) throw new Error("Missing OPENAI_API_KEY env var");

// Split into paragraph-aware chunks. Paragraphs shorter than CHUNK_SIZE
// are kept whole; longer ones are sliced at character boundaries.
function chunkText(text: string): string[] {
  const paragraphs = text.split(/\n\n+/).map((p) => p.trim()).filter((p) => p.length > 40);
  const chunks: string[] = [];

  for (const para of paragraphs) {
    if (para.length <= CHUNK_SIZE) {
      chunks.push(para);
    } else {
      for (let i = 0; i < para.length; i += CHUNK_SIZE) {
        const slice = para.slice(i, i + CHUNK_SIZE).trim();
        if (slice.length > 40) chunks.push(slice);
      }
    }
  }
  return chunks;
}

async function main() {
  const mongo = new MongoClient(MONGO_URI as string);
  const openai = new OpenAI();

  await mongo.connect();
  const col = mongo.db("rag_demo").collection("book_chunks");

  // Fresh run — wipe previous data
  await col.deleteMany({});

  const raw = fs.readFileSync(BOOK_PATH, "utf-8");
  const chunks = chunkText(raw);
  console.log(`Ingesting ${chunks.length} chunks from "${BOOK_PATH}" ...`);

  for (let i = 0; i < chunks.length; i++) {
    const text = chunks[i];

    const res = await openai.embeddings.create({
      model: "text-embedding-3-small",
      input: text,
    });

    await col.insertOne({
      text,
      embedding: res.data[0].embedding,
      chunkIndex: i,
    });

    if (i % 20 === 0) process.stdout.write(`  ${i + 1}/${chunks.length}\r`);
  }

  console.log(`\nDone. ${chunks.length} chunks stored in MongoDB.`);
  console.log("Next step: create the Atlas Vector Search index (see README).");

  await mongo.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
