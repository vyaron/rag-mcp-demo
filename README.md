# RAG + MCP Demo — Book Q&A Agent

Stack: TypeScript · MongoDB Atlas Vector Search · OpenAI Embeddings · MCP

---

## Setup

```bash
npm install

# Set env vars (PowerShell)
$env:MONGO_URI="mongodb+srv://<user>:<pass>@<cluster>.mongodb.net/?retryWrites=true&w=majority"
$env:OPENAI_API_KEY="sk-..."
$env:BOOK_PATH="./books/TheArtOfWar.txt"
```

---

## Step 1 — Ingest the book

```bash
npm run ingest
```

This will:
1. Read `book.txt` and split it into ~500-character chunks
2. Embed each chunk with `text-embedding-3-small`
3. Store `{ text, embedding, chunkIndex }` documents in `rag_demo.book_chunks`

---

## Step 2 — Create the Atlas Vector Search index

In MongoDB Atlas → your cluster → **Search** tab → **Create Search Index**:

- Type: **Vector Search**
- Collection: `rag_demo.book_chunks`
- Index name: `book_vector_index`
- JSON definition:

```json
{
  "fields": [
    {
      "type": "vector",
      "path": "embedding",
      "numDimensions": 1536,
      "similarity": "cosine"
    }
  ]
}
```

Wait ~1 minute for the index to build.

---

## Step 3 — Run the MCP server (for Claude Desktop)

Edit `claude_desktop_config.json` with your real paths and credentials,
then copy it to:

- **macOS:** `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Windows:** `%APPDATA%\Claude\claude_desktop_config.json`

Restart Claude Desktop. You should see **book-rag** in the tools list.

---

## Step 4 — Test it in Claude Desktop

Try prompts like:

> "Using the book, what does the author say about leadership under pressure?"

> "Find all passages related to trust and betrayal."

> "Summarize the book's view on solitude — cite the passages you used."

Claude will call `search_book`, retrieve the relevant chunks from Atlas,
and answer based only on what's actually in the book.
