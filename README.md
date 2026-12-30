# Doon Discount Bazaar shop

## Go live
1. Push this folder to a GitHub repository (keep it private if you like).
2. Cloudflare dashboard > Storage & databases > D1: create a database called `shop`. Run everything in `schema.sql` in its Console.
3. Copy the Database ID into `wrangler.toml`, commit and push.
4. Workers & Pages > Create > import your GitHub repository. Deploy command: `npx wrangler deploy`.
5. In the Worker: Settings > Variables and Secrets. Add these as type **Secret**:
   - `ADMIN_PASSWORD`: 12+ characters, long and unique
   - `SESSION_SECRET`: 40+ random characters
   - `GEOAPIFY_KEY`: optional, from geoapify.com (enables distance-based delivery)
6. Admin panel is at `/admin.html`. Add products, then set your UPI ID and delivery charges.

Never put secrets in the code or GitHub.

## Payments
UPI payments go straight to your account, with no gateway. The site cannot verify them, so **check the money in your Paytm/bank statement before shipping**, then tick "Payment received". Copy your exact UPI ID from your Paytm app. Test with a ₹1 product first: some UPI apps block prefilled links to personal IDs.
