# French Names Australia MCP server

This repository contains a read-only Model Context Protocol server for the French Names Australia datasets.

## Scope

The server exposes:

- 1020 toponym records from the Baudin, d'Entrecasteaux, and Flinders expeditions;
- 2914 dated route positions for the three expeditions, plus 7 vessel trajectories;
- 4642 day entries from twelve onboard journals of the three expeditions, in French and English;
- passages from 533 pages of the website and 73 documents it does not publish;
- 134 events from the Baudin expedition timeline;
- 75 bilingual remarkable dates covering the three expeditions;
- latitude and longitude for every located toponym;
- complete French and English characteristics and history;
- 343 French translations of Flinders quotations and 143 Hakluyt attributions;
- structured, exhaustive statistics over the matching corpus;
- the 40 plates of the atlas by Lesueur and Petit, and 333 images of the toponym records, displayed as a gallery in the conversation by clients that support MCP Apps;
- the 3D models of Le Géographe and Le Naturaliste, displayed the same way.

The JSON and GeoJSON files in `data/` remain the sources of truth. The MCP server does not call an LLM and does not modify the datasets. One tool, `search_documents`, queries OpenAI's vector store search; every other tool answers from the repository alone.

### Known data caveats

- 24 toponyms carry no coordinates (3 Baudin, 21 Flinders). They are returned with `located: false`, excluded from every geographic filter, and listed under `invariants.unlocatedCodes`.
- The published route tables sometimes record a position under a collective label, which does not name the same hulls throughout the voyage. The server resolves those labels and never returns one as a vessel. See **Collective labels** below.
- `data/retour_naturaliste.json` and `data/flinders_carte_releves.json` are already folded into the route GeoJSON files, which the server treats as the single source for routes.
- State codes are spelled inconsistently across corpora (`Tas` and `QLD`). All state matching ignores case.

## Endpoint

The endpoint is live, public, and needs no key:

```text
https://www.frenchplacenames.au/api/mcp
https://french-names-australia.vercel.app/api/mcp
```

While developing, `npm run mcp:dev` serves the same handler at `http://localhost:3333/api/mcp`, and `vercel dev` at `http://localhost:3000/api/mcp`.

The endpoint uses stateless Streamable HTTP with JSON responses. Since it is already public, **a deployment publishes whatever the repository holds** — check `npm test` and `npm run mcp:smoke` before shipping.

## Tools

| Tool | Purpose |
| --- | --- |
| `search_toponyms` | Search names, Indigenous names, characteristics, history, French quotations, attributions, and Flinders classification, in French or English. |
| `get_toponym` | Retrieve one complete, untruncated record by code, quotation and attribution included. |
| `find_nearby_toponyms` | Find records around a latitude and longitude using Haversine distance. |
| `analyze_toponyms` | Calculate exhaustive statistics, field coverage, distinct counts, and geographic summaries. |
| `search_route_positions` | Search the daily route positions by expedition, vessel, date, area, and route qualifier. |
| `get_route_summary` | Aggregate the routes by expedition, vessel, year, section, or route table. |
| `search_journals` | Exhaustive full-text search across the twelve journals. |
| `search_documents` | Closest passages, by meaning, in the website pages and the documents the website does not publish. Not exhaustive. |
| `get_journal_day` | Read one ISO date across every journal, route position, timeline event, and milestone. |
| `search_timeline` | Search Baudin timeline events by text, date, vessel, and interpolation status. |
| `list_remarkable_dates` | List the milestone dates of the three expeditions, in French and English. |
| `get_dataset_summary` | Inspect corpus size, sources, coordinate and date bounds, and integrity invariants. |
| `show_images` | Find illustrations and photographs, and display them as a gallery; elsewhere, return titles, credits, links, and up to three pictures. |
| `show_ship_3d` | Display the interactive 3D model of Le Géographe or Le Naturaliste (`ship`); elsewhere, return a description, links, and a picture. |

Detailed result lists are paginated. Pagination never limits `analyze_toponyms`, `get_route_summary`, or `get_journal_day`: they always use every matching record and return `truncated: false`.

`detailsLink` and `detailsLink_en` are full addresses. The datasets store bare file names, some of them in `.rtf`; `mcp/site.js` repairs them as `map.html` does.

### 3D view

`show_ship_3d` follows the [MCP Apps](https://modelcontextprotocol.io/extensions/apps/overview) standard, so one view serves Claude, ChatGPT, and the other hosts that implement it. The tool names a `ui://` resource, `mcp/navire-3d.html`, which the host renders in a sandboxed frame. The frame loads the viewer, the model, and the MCP Apps client from the website, the only origin its content security policy allows.

- `mcp/navire3d.js` holds the addresses and the texts of each ship. The viewer, the model address, and its settings must match those in the page of its ship, `legeographe.html` or `lenaturaliste.html`; a test checks it.
- The viewer is `lib/navire-3d/navire-3d.min.js`, the same as on the ship pages (see its `LISEZMOI.md`).
- One view serves both ships. It learns which one to show from the call (`ship`, `geographe` by default) or from the answer, and falls back to Le Géographe if the host sends neither within four seconds.
- The pictures are read from literal paths: Vercel bundles only the files it can find that way, so a computed path would work locally and break the deployed server.
- Hosts cache the view by its address. After changing `mcp/navire-3d.html` in production, raise the number in `SHIP_VIEW_URI`.
- `lib/ext-apps/app-with-deps.js` is the browser client of `@modelcontextprotocol/ext-apps` 1.7.5, copied unchanged. The 2.x line needs version 2 of the MCP SDK.
- `FNA_SITE_URL` points the view at another copy of the website, for tests only: `FNA_SITE_URL=http://localhost:3000 npm run mcp:dev`. That copy must send `Access-Control-Allow-Origin`.

### Images

`show_images` works the same way, with the view `mcp/images.html` and the address `IMAGES_VIEW_URI`: raise its number after changing the view in production.

- `mcp/images_catalogue.json` lists the images. `scripts/catalogue_images.py` builds it; run it again after changing the images or the sources of the records.
- An image is listed only when its source is known and its licence verified. The script names the ones it leaves out. Authors and licences come from Wikimedia Commons and are kept in `data/img_credits.json`; `--credits` reads them again.
- Whole plates come from the Internet Archive scan that `Viewer.html` also uses, so its address is in the content security policy. They take 1 to 15 seconds; the gallery shows the thumbnail meanwhile, and keeps it if the scan does not answer.
- Thumbnails of the plates are in `img/atlas/vignettes/`. `--vignettes` rebuilds them from `illustrations/`, which is not in the repository. Plates III to VII have no local copy: their thumbnails come from Internet Archive.
- Answers stay under 120,000 characters, pictures included; a test checks it. Above about 150,000, Claude no longer passes the answer to the view.

### Clients that display the views

Observed on 29 December 2026 with `show_ship_3d`: Codex displays the view. The ChatGPT chat calls the tool but never asks for the view, and falls back to the links and the picture. Claude has not been tried.

### Route qualifiers

### Vessels

Every position carries:

| Field | Meaning |
| --- | --- |
| `navires` | The hulls the reading actually places. This is the authoritative field. |
| `navire` | Those hulls as one label, for example `le Géographe et le Naturaliste`. |
| `navireSource` | The label as the published route table wrote it, kept for traceability. |
| `navireCollectif` | Whether that source label was a collective one. |

The `vessel` filter matches `navires` and `navireSource`, ignoring case and accents. Asking for `le Géographe` therefore returns every reading that places it, not only the days it held its own table.

### Collective labels

`les corvettes` is a misleading label: it does not designate the same pair from one end of the voyage to the other. The server resolves it exactly as `map.html` does when it draws the routes:

1. Until 18 November 1802, when the Naturaliste left Port Jackson for France, it means the Géographe and the Naturaliste. After that date it means the Géographe and the Casuarina, bought on the spot.
2. When a companion holds its own table on the same day, it was surveyed separately, so the collective position is the flagship's alone.

The Recherche and the Espérance sailed in company for the whole d'Entrecasteaux expedition; the tables record a single position for both, and every one of those positions names the two ships.

Resolved, the readings place the hulls as follows:

| Hull | Readings | Own tables |
| --- | --- | --- |
| la Recherche | 1009 | — |
| l'Espérance | 1009 | — |
| le Naturaliste | 950 | 561 |
| le Géographe | 776 | 207 |
| l'Investigator | 448 | 448 |
| le Casuarina | 220 | 75 |
| le Cumberland | 39 | 39 |
| le Porpoise | 6 | 6 |

Group `get_route_summary` by `coque` to count one row per ship, a shared reading counting for each; by `navire` for the reconciled pairs; by `navireSource` to go back to the published tables.

`search_route_positions` accepts a `flags` object built from these qualifiers, each a boolean:

`extrapole`, `mouillage`, `contournement`, `renfloue`, `de_conserve`, `releve_corrige`, `releve_carte`.

### Journal sources

`baudin`, `baudin_autographe`, `breton`, `anonyme`, `geographe`, `hamelin`, `hamelin_manuscrit`, `charles_baudin` (Baudin); `entrecasteaux`, `labillardiere` (d'Entrecasteaux); `flinders`, `flinders_navigation` (Flinders).

Every journal has an English text: pass `language: "en"`. `originalLanguage` says which text is the original: English for Flinders, French elsewhere. The 114 days of Breton that have no point on the route, and so are not shown on the map, have their translation in `data/journal_breton_en.json`.

`baudin_autographe` covers volumes 2 to 5 of Baudin's sea journal (20 February 1801 – 5 August 1803), from the autograph manuscript (Archives nationales, Marine 5JJ/37 to 40) as edited by Marc Soviche — the text `map.html` displays, read from `data/journaux/baudin_fr.json` and `baudin_en.json`. Three days the edition leaves out (18–20 June 1802, observations only) were transcribed by eye from the BnF typescript copy and say so in a bracketed note.

The raw OCR of the BnF typescript (`data/journal_baudin_bnf.json`) is no longer served: its text was too noisy to quote.

### Website pages and other documents

`search_documents` searches the assistant's vector store, restricted to two collections: `pages` (the website's pages and detail sheets) and `documents` (Gicquel, Ronsard, Leschenault, Louis and Henri Freycinet, Bougainville, Flinders's letters and books, research files, bibliographies). An empty `query` lists them; `document` searches inside one.

- It needs `OPENAI_API_KEY` and `VECTOR_STORE_ID`, already set on Vercel for the assistant. Each search is billed by OpenAI (list price: 2.50 USD per 1,000).
- The texts stay out of this repository, which is public: only `mcp/documents_catalogue.json` (titles, authors, sources) is committed. The exception is the eleven research files on Flinders, which are public in the [FlindersPlaceNames repository](https://github.com/tdeviaris/FlindersPlaceNames/tree/main/data/dossiers) and on its website.
- The filters rely on attributes set on the store's files. `rag/indexer.mjs` sets them after each upload and rewrites the catalogue; `node rag/etiqueter.mjs --magasin vs_xxx` does it alone. Commit the catalogue when it changes.

## Resources

```text
fna://dataset/summary
fna://toponyms/{code}/{language}
fna://routes/{expedition}
fna://journals/{date}
ui://frenchplacenames/navire-3d-v3.html
```

Examples:

```text
fna://toponyms/Flinders055/both
fna://routes/Flinders
fna://journals/1802-04-08
```

Supported languages are `fr`, `en`, and `both`. Supported expeditions are `Baudin`, `Entrecasteaux`, and `Flinders`.

## Test environment

Four npm scripts. None of them needs Vercel, a network, or an API key (`mcp:smoke` only lists the documents).

```bash
npm install
npm test            # tests over the datasets, the queries, and the MCP transport
npm run mcp:smoke   # calls every tool and resource once, and reports
npm run mcp:dev     # HTTP endpoint on http://localhost:3333/api/mcp
npm run mcp:stdio   # stdio endpoint, for local MCP clients
npm run mcp:inspect # the official MCP Inspector, wired to the stdio endpoint
```

`npm run mcp:dev` mounts the very same handler that Vercel deploys as `api/mcp.js`, behind a plain Node HTTP server. Origin and host checks, transport, and tools are identical to production, so what passes locally holds once deployed. Pass `--port` to move it:

```bash
npm run mcp:dev -- --port 4000
```

`npm run mcp:smoke` is the quickest way to see the whole surface answer at once. It prints, per tool, the response time, the weight of the payload in a context window, and a one-line reading of the result:

```text
  ok   get_dataset_summary        4 ms     7 Ko  1020 toponymes, 2914 positions, 4642 jours de journal
  ok   search_route_positions     6 ms     7 Ko  776 relevés placent le Géographe
  ok   get_route_summary         17 ms     6 Ko  l'Espérance 1009, la Recherche 1009, le Naturaliste 950, …
```

It runs in memory by default. Point it at a running endpoint, local or deployed, to test the network path:

```bash
npm run mcp:smoke -- --url http://localhost:3333/api/mcp
npm run mcp:smoke -- --url https://www.frenchplacenames.au/api/mcp
```

Exit code 1 on any failure, so it fits a CI step.

### By hand

```bash
curl -s -X POST http://localhost:3333/api/mcp \
  -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

### MCP Inspector

```bash
npm run mcp:inspect
```

The inspector opens in the browser, already connected over stdio. To inspect the HTTP endpoint instead, run `npm run mcp:dev` in one terminal, `npx @modelcontextprotocol/inspector` in another, choose **Streamable HTTP**, and enter `http://localhost:3333/api/mcp`.

### With Vercel

`vercel dev` still works and serves the website alongside the endpoint, at `http://localhost:3000/api/mcp`. It is the right check before deploying; `npm run mcp:dev` is the faster loop while developing.

## Calling the server from an LLM

The server is public and needs no key. Two transports are available, and the right one depends on the client:

| Transport | Endpoint | For |
| --- | --- | --- |
| Streamable HTTP | `https://www.frenchplacenames.au/api/mcp` | Remote clients: Claude.ai, ChatGPT, the Anthropic and OpenAI APIs, anything hosted |
| stdio | `node mcp/bin/stdio.js` | Local clients on a machine holding a clone: Claude Desktop, Claude Code, IDEs |

Prefer HTTP whenever the client supports it: no clone, no Node, and every client sees the same deployed version.

### Claude Code

```bash
claude mcp add --transport http french-names-australia https://www.frenchplacenames.au/api/mcp
```

From a clone, over stdio:

```bash
claude mcp add french-names-australia -- node /absolute/path/to/FrenchNamesAustralia/mcp/bin/stdio.js
```

### Claude Desktop, and any client taking an `mcpServers` block

Remote, in `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "french-names-australia": {
      "url": "https://www.frenchplacenames.au/api/mcp"
    }
  }
}
```

Local, from a clone:

```json
{
  "mcpServers": {
    "french-names-australia": {
      "command": "node",
      "args": ["/absolute/path/to/FrenchNamesAustralia/mcp/bin/stdio.js"]
    }
  }
}
```

The path must be absolute: the client does not start in the repository.

### VS Code

In `.vscode/mcp.json`:

```json
{
  "servers": {
    "french-names-australia": {
      "type": "http",
      "url": "https://www.frenchplacenames.au/api/mcp"
    }
  }
}
```

### Claude API, from your own code

The MCP connector needs two halves in the same request: the server under `mcp_servers`, and a matching toolset under `tools`. Passing only the first is a validation error. Beta header `mcp-client-2025-11-20`.

```python
import anthropic

client = anthropic.Anthropic()

response = client.beta.messages.create(
    model="claude-opus-5",
    max_tokens=16000,
    betas=["mcp-client-2025-11-20"],
    mcp_servers=[{
        "type": "url",
        "url": "https://www.frenchplacenames.au/api/mcp",
        "name": "french-names-australia",
    }],
    tools=[{"type": "mcp_toolset", "mcp_server_name": "french-names-australia"}],
    messages=[{
        "role": "user",
        "content": "Où était le Géographe le 8 avril 1802, et que dit le journal de ce jour-là ?",
    }],
)
```

Not available on Amazon Bedrock, Vertex AI, or Microsoft Foundry.

### OpenAI API, from your own code

```javascript
const response = await openai.responses.create({
  model: 'gpt-4.1',
  input: "Combien de toponymes Flinders a-t-il laissés en Tasmanie ?",
  tools: [{
    type: 'mcp',
    server_label: 'french_names_australia',
    server_url: 'https://www.frenchplacenames.au/api/mcp',
    require_approval: 'never',
  }],
});
```

### Pointing a client at a local build

Any of the HTTP configurations above accepts `http://localhost:3333/api/mcp` once `npm run mcp:dev` is running. Localhost is allowed by the origin and host checks. A hosted LLM, on the other hand, cannot reach your machine: testing an unreleased change from Claude.ai or the OpenAI API means deploying it first.

### What to tell the model

The server already describes itself: the `instructions` it returns on connection state the corpora, the vessel reconciliation, and which tool to prefer. Worth adding on your side is only what the server cannot know — that quotations and attributions exist for Flinders alone, and that narrative fields come in French and English.

## Query examples

Search the French history fields:

```json
{
  "query": "relations scientifiques",
  "language": "fr",
  "fields": ["history"],
  "limit": 50
}
```

Find the Flinders toponyms named from the Investigator's crew:

```json
{
  "expedition": "Flinders",
  "query": "Investigator",
  "fields": ["classification"],
  "limit": 100
}
```

Find records around a coordinate:

```json
{
  "latitude": -38.85044,
  "longitude": 146.07164,
  "radiusKm": 100,
  "language": "both",
  "limit": 100
}
```

Count the complete corpus by expedition and state:

```json
{
  "groupBy": ["expedition", "state"],
  "distinctBy": ["code"]
}
```

Every position of the Espérance, which is also every position of the Recherche:

```json
{
  "vessel": "l'Espérance"
}
```

Every reading that places the Géographe, its own tables and the collective ones alike:

```json
{
  "vessel": "le Géographe"
}
```

One row per hull, across the three expeditions:

```json
{
  "groupBy": ["coque"]
}
```

Where the Géographe lay at anchor during April 1802:

```json
{
  "vessel": "le Géographe",
  "dateFrom": "1802-04-01",
  "dateTo": "1802-04-30",
  "flags": { "mouillage": true }
}
```

Compare the three expeditions year by year:

```json
{
  "groupBy": ["expedition", "year"]
}
```

Read one day across every source:

```json
{
  "date": "1802-04-08"
}
```

## Security

- All tools are marked read-only, non-destructive, and idempotent.
- There is no arbitrary SQL, filesystem path, or URL input.
- `search_documents` returns passages only, and never the path of a personal folder.
- Inputs are validated with Zod and detailed lists are capped at 200 records per page.
- Unknown browser origins and host headers are rejected.
- Server-side MCP clients may connect without an `Origin` header.
- The current MVP does not implement authentication because it exposes public academic data only.
- Configure `MCP_ALLOWED_ORIGINS` and `MCP_ALLOWED_HOSTS` as comma-separated environment variables if additional domains are required.

Before a public production launch, configure monitoring and reasonable traffic protection in Vercel.

## Footprint

Loading every dataset takes about 1 s and roughly 390 MB of heap on a cold start. The two Natural Earth basemap files in `data/` are never loaded by the server.
