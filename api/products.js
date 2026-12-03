// Vercel serverless function. The enquiry form asks this for the laptops we have,
// with their prices, straight from the Airtable "Product information" table.
// The Airtable key lives only in the Vercel environment variable AIRTABLE_TOKEN,
// so visitors can never read it from the page.

const BASE_ID = process.env.AIRTABLE_BASE_ID || "appO5Unen7EaVw61v"; // Tech Support Sales CRM
const TABLE_ID = process.env.AIRTABLE_PRODUCTS_TABLE || "tblrp5fM7IKiibsIa"; // Product information
const TIMEOUT_MS = 8000;
const MAX_PAGES = 5; // Airtable sends up to 100 records a page

// Only laptops in stock and marked Available (not "Out of stock" or "Discontinued").
const FORMULA = 'AND({Stock Available} > 0, {Product Status} = "Available")';
const FIELDS = ["Product name", "Brand", "Price"];

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ ok: false, message: "Method not allowed." });
  }

  const token = process.env.AIRTABLE_TOKEN;
  if (!token) {
    return res.status(503).json({ ok: false, message: "The product list is not configured." });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const records = [];
    let offset = "";
    for (let page = 0; page < MAX_PAGES; page++) {
      // encodeURIComponent writes spaces as %20, which Airtable reads in field names.
      const query = [["filterByFormula", FORMULA], ["pageSize", "100"]]
        .concat(FIELDS.map((f) => ["fields[]", f]))
        .concat(offset ? [["offset", offset]] : [])
        .map(([k, v]) => encodeURIComponent(k) + "=" + encodeURIComponent(v))
        .join("&");

      const airRes = await fetch(`https://api.airtable.com/v0/${BASE_ID}/${TABLE_ID}?${query}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      });
      if (!airRes.ok) {
        return res.status(502).json({ ok: false, message: "Could not load the product list." });
      }
      const data = await airRes.json();
      records.push(...(Array.isArray(data.records) ? data.records : []));
      offset = typeof data.offset === "string" ? data.offset : "";
      if (!offset) break;
    }

    // Keep only the three fields the page needs, and only rows with a name and a real price.
    const products = records
      .map((r) => r.fields || {})
      .map((f) => ({
        // Not shortened: the name is sent to Make and must match Airtable exactly.
        name: typeof f["Product name"] === "string" && f["Product name"].length <= 300 ? f["Product name"].trim() : "",
        brand: typeof f["Brand"] === "string" ? f["Brand"].trim().slice(0, 40) : "",
        price: typeof f["Price"] === "number" && f["Price"] > 0 ? Math.round(f["Price"]) : 0,
      }))
      .filter((p) => p.name && p.price)
      .sort((a, b) => a.brand.localeCompare(b.brand) || a.price - b.price || a.name.localeCompare(b.name));

    // Vercel keeps the answer for 5 minutes, so a price changed in Airtable shows on
    // the page within about 5 minutes, and Airtable is not asked on every visit.
    res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600");
    return res.status(200).json({ ok: true, products });
  } catch (err) {
    return res.status(502).json({ ok: false, message: "Could not load the product list." });
  } finally {
    clearTimeout(timer);
  }
};
