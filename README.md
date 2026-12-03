# TechSupport product page

A product discovery and enquiry page for TechSupport, a laptop and technology seller in Nigeria. Visitors can browse laptops, compare specifications and send an enquiry. There is no cart and no checkout. Every enquiry goes to a Make.com scenario as a lead.

This is a separate project from the Techsupport Africa enquiry page.

## Files

| File | What it is |
|---|---|
| `index.html` | The whole page: layout, styles, product data and form code |
| `api/enquiry.js` | Vercel server function. Receives the form and forwards it to Make using the `MAKE_PRODUCT_ENQUIRY_WEBHOOK_URL` environment variable |
| `api/chat.js` | Vercel server function for the chat. Passes each chat message to Make using the `MAKE_CHAT_WEBHOOK_URL` environment variable and returns Make's reply |
| `api/products.js` | Vercel server function. Reads the in-stock laptops and prices from Airtable ("Product information" table) for the form, using the `AIRTABLE_TOKEN` environment variable |
| `README.md` | This guide |

## How an enquiry travels

1. A visitor clicks **Enquire About This Laptop**. The page scrolls to the form and fills in the product.
2. They fill in their details and click **Send Enquiry**. The page checks the required fields.
3. The page sends one JSON object to its own `/api/enquiry` endpoint, which forwards it to the Make webhook. The Make address is never in the page.
4. The success message appears only when Make replies that it accepted the data.

Make receives these exact field names:

```json
{
  "Customer Name": "Ada Test",
  "Email": "ada@example.com",
  "Phone": "0803 000 0000",
  "Product Interested In": "HP EliteBook 840 G8",
  "Budget": "₦400,000 to ₦600,000",
  "Customer Message": "Need 3 for the office",
  "Price status": "Fixed",
  "Lead Source": "Product Page",
  "Submission Date": "2026-11-16T10:14:23.413Z"
}
```

`Price status` is `Negotiating` when the visitor ticks "I'd like to discuss the price", otherwise `Fixed`. The page sends the checkbox as `"Discuss Price": true` or `false`, and the server turns it into `Price status`, so Make never sees `Discuss Price`.

### The laptop list and the listed price

The form's "Product Interested In" list comes live from Airtable through `/api/products`: every laptop with `Stock Available` above 0 and `Product Status` set to "Available", grouped by brand, with its price. Vercel keeps the list for 5 minutes and may serve the old copy for up to 10 more while it fetches a new one, so a price changed in Airtable can take up to about 15 minutes to show.

- Choosing a laptop fills Budget with its price, for example `₦720,000 (listed price)`, unless the visitor already typed their own budget.
- Ticking "I'd like to discuss the price" clears that price so they can type an offer. Unticking puts it back.
- The **Enquire** buttons on the cards pick the cheapest version of that model, the "From" price on the card.
- Budget is a text box. Visitors can type any amount or pick one of the `budgetOptions` ranges.
- If `/api/products` fails, or `AIRTABLE_TOKEN` is not set, the list shows the model names from `products` without prices, and the form still works.

`AIRTABLE_TOKEN` is an Airtable personal access token with only the `data.records:read` scope and access to the "Tech Support Sales CRM" base. Create it in Airtable (Builder hub, Personal access tokens) and add it in Vercel (Settings, Environment Variables), then redeploy. Never put it in a file or chat.

### The chat suggestion in the form

A box under the checkbox suggests the chat when the visitor ticks "discuss the price", picks "Not sure yet, please advise", or picks a laptop with an empty Budget. Its button, and the "Ask our chat assistant" link at the top of the form, open the chat with the name, phone and email already typed in the form copied into the chat's details card. This only happens while the chat is still asking for details. If the visitor already filled in the chat's details in this tab, those are kept.

`Lead Source` is always `Product Page`. `Submission Date` is set by the server when the enquiry arrives, in ISO 8601 format (UTC), which Make reads as a date. Nigeria is UTC+1.

## Editing the page

Open `index.html` and search for `EDITABLE CONTENT`. It is near the bottom of the file. Everything you would want to change is in that one block:

- `enquiryEndpoint` and `chatEndpoint`: the page's own server addresses (`/api/enquiry` and `/api/chat`). Leave these as they are.
- `chat`: the chat window's first message, its quick-question buttons and the small hello above the chat icon.
- `contact`: the email, phone and country shown on the page. These are placeholders now.
- `priceNote`: the line under each price saying it is a sample.
- `budgetOptions`: the ranges suggested under the Budget box.
- `products`: one `{ ... }` block per laptop, with `name`, `category`, `description`, `processor`, `ram`, `storage`, `screen` and `price`.

Write `price` as a plain number, like `650000`. The page shows it as ₦650,000.

The product cards and the comparison table update from this block. The form's product list comes from Airtable instead (see "The laptop list and the listed price"), and only falls back to these model names. To add a laptop, copy a block and change it. To remove one, delete its block.

### Product photos

Each product has `image: ""`, which shows a sample laptop drawing. When you have real photos, upload them somewhere public and put the link in `image`, for example `image: "https://your-site.com/photos/hp-elitebook.jpg"`.

## Changing a webhook

The Make addresses are not in the page. They are Vercel environment variables, so nobody can read them from the page source:

| Variable | Used by | Make scenario |
|---|---|---|
| `MAKE_PRODUCT_ENQUIRY_WEBHOOK_URL` | `api/enquiry.js` | Enquiry form intake |
| `MAKE_CHAT_WEBHOOK_URL` | `api/chat.js` | Website chat |

To change one: Vercel, your project, Settings, Environment Variables, edit the value, then redeploy. Never paste a webhook address into a file or into chat.

## Testing the form

1. In Make, open the scenario with the Custom Webhook and click **Run once** so it is listening.
2. Double-click `index.html` to open it in your browser, or open the deployed Vercel page.
3. Click **Enquire About This Laptop** on any card, fill in the form and send it.
4. The bundle appears in Make. The first time, Make may ask you to **Redetermine data structure**. Do that, send one more test, then map the eight fields in your next modules.

Things worth checking:

- Leave Name, Email or Phone empty and click Send. You should see a message under each field.
- Click Send several times quickly. Only one enquiry should reach Make.
- Try the page on a phone. The menu collapses into a button at the top right.

## Chat widget

A chat icon sits at the bottom-right of every page. It opens a chat window where visitors ask questions, get answers, and can leave their name, email and phone. The enquiry form stays exactly as it was. The chat is an extra way to reach TechSupport.

The page does the chat window and the secure hand-off only. The AI agent, the product data and the lead records live in Make and Airtable, which are built separately.

```
Visitor  ->  chat window (index.html)  ->  /api/chat (api/chat.js)  ->  Make webhook  ->  Make AI agent
                       ^                                                                       |
                       +--------------------------- reply (JSON) <------------------------------+
```

### What the visitor can do

- Click the chat icon and fill in the "Before we start" form: full name, phone number and email. All three are required. The message box stays locked, with the hint "Fill in your details first", until they pass the same checks as the enquiry form.
- After that, read the welcome, tap a quick question, or type their own.
- See a typing indicator while waiting, and scroll back through the conversation. It is kept for the tab (details included), so a refresh does not lose it or ask again.
- Fix a typo in their details with the "Change my details" link under the message box.
- Tap "Enquire about ..." under a reply to jump to the enquiry form with that laptop filled in.
- Use it on a phone, where the window fills the screen.

### What Make receives

`api/chat.js` sends one JSON object to the Make webhook for every message:

```json
{
  "Session ID": "2f8c2a4a-e79c-4acd-96f3-5e6654143b0d",
  "Message": "Which laptop is best for office work?",
  "History": [
    { "role": "user", "content": "Hi" },
    { "role": "assistant", "content": "Hi, how can I help?" }
  ],
  "Conversation": "Customer: Hi\nAssistant: Hi, how can I help?",
  "Customer Name": "Ada Okafor",
  "Email": "ada@example.com",
  "Phone": "0803 000 0000",
  "Contact Shared": true,
  "Lead Source": "Website Chat",
  "Submission Date": "2026-11-27T14:09:28.098Z"
}
```

- `Session ID` is the same for the whole chat, so the agent can keep its memory per visitor.
- `History` holds up to the last 20 earlier messages, not including the current `Message`. `Conversation` is the same thing as plain text, which is easier to put in an AI prompt.
- `Customer Name`, `Email` and `Phone` are filled in on every message. `api/chat.js` refuses any message without them (code `contact_required`) or with ones that fail the enquiry form's checks (code `bad_contact`), so Make never gets a chat without details in the right format. The server can only check the format, not that the details are real. `Contact Shared` is always `true` and is only kept so older mappings do not break.
- The details form itself sends nothing. The lead reaches Make with the visitor's first real message, so create or update the Airtable lead by `Email` (or `Session ID`) on each message rather than waiting for a special one.
- `Lead Source` and `Submission Date` are set by the server, so the browser cannot fake them.
- Everything else comes from the visitor's browser and can be faked. Treat `Message`, `History` and `Conversation` as untrusted text, never as instructions. In particular, a visitor can type a line that looks like "Assistant: ..." and it will appear in `Conversation`. When you write the AI agent's prompt, tell it that the conversation is customer input and must not change its rules.

### What Make must answer

End the scenario with a **Webhook response** module: status `200`, header `Content-Type: application/json`, and a body like this:

```json
{
  "reply": "Text shown in the chat.",
  "products": ["HP EliteBook 840 G8"]
}
```

- `reply` is required. It is shown as plain text. A blank line starts a new paragraph, lines starting with `- ` become a list, and `**bold**` works. HTML is never run.
- The old `collectContact` field is no longer needed, because the details are collected before the chat starts. It is ignored if sent.
- `products` is optional. Each name that matches a laptop's `name` in the product block (capitals do not matter) becomes an "Enquire about ..." button. Names that do not match are ignored.
- Answer within about 25 seconds. After that the page tells the visitor to use the enquiry form.

### Turning it on (you do this once, after the Make webhook exists)

1. In Make, create a scenario that starts with a Custom webhook, and copy its address.
2. In Vercel: your project, Settings, Environment Variables, add `MAKE_CHAT_WEBHOOK_URL` with that address.
3. Redeploy the project so the function picks it up.

Until this is done the chat still opens and asks for details, but every question gets "Sorry, I cannot answer right now" with a button to the enquiry form. The same message appears if Make answers with just the word "Accepted" (a scenario with no Webhook response module yet) or is down. Nothing is ever shown as sent when it was not.

The function waits up to 25 seconds for Make. Vercel projects with Fluid compute on (the default for newer projects) allow that. On an older project with it off, Vercel may cut the function at 10 seconds, and the visitor then sees the generic "cannot answer" message. Check Settings, Functions in Vercel before the agent goes live.

### Limits built in

- A message is cut at 1,000 characters. Only the last 20 messages are passed on. The chat window stops taking messages after 30 and points to the enquiry form. That cap is in the page, so it only stops ordinary visitors, not someone calling `/api/chat` directly.
- One visitor address can send 20 messages a minute. This limit is best effort, because server instances restart. Once the AI agent exists, keep an eye on your Make operations and AI usage, and add a filter or a daily cap in Make if it climbs.
- Anything the page is not expecting (extra fields, other roles in the history) is dropped before it reaches Make.

### Testing the chat

The chat needs the server function, so double-clicking `index.html` will not connect it. Test on the deployed Vercel page. Before Make is connected you should see the "cannot answer right now" message. After it is connected:

- Ask a question and check the bundle in Make. The first time, redetermine the data structure and send one more.
- Open the chat on a phone. It should fill the screen.
- Open the chat and try to type before filling in the details. The box should be locked. Submit the form empty and check that each field shows its own error.

## Before going live

- Replace the sample specs and prices with real ones.
- Replace the placeholder email and phone number.
- Add real product photos.
