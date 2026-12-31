# Prime Maths Tutoring website

A website for Prime Maths Tutoring: a home page, a booking page, a contact page, free guides and a student area. It's plain HTML and CSS with no build step, so it can be hosted for free on GitHub Pages.

## What's in here

| File | What it is |
| --- | --- |
| `index.html` | The home page: almost all the text lives here |
| `book.html` | The booking page. It isn't in the tabs; the "Book a free intro" buttons lead to it |
| `student-area.html` | Shows families what the student area does. Its pictures, in `images/student-area/`, are taken from the real pages with a made-up student: run `node portal-setup/screenshots/take.js` again after changing how the student area looks |
| `contact.html` | The contact page, with a "What's it about?" picker. Links like `/contact?topic=prices` open it with that topic already picked |
| `robots.txt`, `sitemap.xml` | Tell search engines they're welcome and list every page |
| `llms.txt` | A plain summary of the business for AI assistants such as ChatGPT and Claude. Update it if prices or details change |
| `404.html` | The page people see if they follow a broken link |
| `guides.html`, `guides/` | The Guides page and the four guides. Only the opening sections are public; the full versions are PDFs for students |
| `katex/` | Fonts and styles for the typeset maths in the guides |
| `portal.html`, `portal.js` | The student area: homework, hand-ins, self-marking, marking, messages, notifications and resources |
| `vendor/supabase.js` | The library the student area uses to talk to Supabase |
| `portal-setup/` | The student area's database, security rules, email sender and schedule, with setup instructions |
| `site.js` | The moving parts: the feedback carousel, the tabs and sending the forms |
| `styles.css` | Colours, fonts and layout |
| `favicon.svg` | The little icon in the browser tab |
| `fonts/` | The typeface (Outfit) and the handwriting on the marked question (Kalam, open licence), hosted with the site |
| `images/logo.svg`, `images/logo.png` | The logo for white backgrounds (printouts, documents) |
| `images/logo-on-dark.svg`, `images/logo-on-dark.png` | The main logo, on black. Use it for profile pictures on Instagram, TikTok and similar |
| `images/og.png` | The preview image that shows when someone shares the link on WhatsApp, iMessage and so on |
| `images/apple-touch-icon.png` | The icon used if someone saves the site to their iPhone home screen |

## Colours

The colours are set once, at the top of `styles.css`, so switching scheme means changing those values. The current scheme is Black & Gold:

| Name | Hex | Used for |
| --- | --- | --- |
| Black | `#0A0A0B` | Page background |
| Gold | `#E8AE4A` | Buttons, links, the logo shapes, highlighted words |
| Prime blue | `#6E8BFF` | Prime dots in the logo |
| Off-white | `#F4F4F2` | Main text |
| Warm grey | `#A6A6A2` | Secondary text |

The logo is "see-through": none of the shapes is filled, so all 100 dots stay visible. `images/logo-on-dark.svg` is the main version; `images/logo.svg` is a version for white backgrounds, with darker gold so it stays readable.

## Feedback carousel

The "What families say" cards scroll on their own every 5 seconds and pause when someone hovers over or taps them. To add a card, search `index.html` for `Feedback carousel`, copy one of the `<li>` blocks below it and change the words. Only use feedback families have actually given, with their permission.

## Putting it live with GitHub Pages

1. Create a new **public** repository on GitHub called `primemathstutoring`.
2. Upload everything in this folder to it, or push it with git.
3. In the repository, go to **Settings → Pages**. Under "Build and deployment", choose **Deploy from a branch**, branch **main**, folder **/ (root)**, then **Save**.
4. After a minute the site is live at `https://harmaansinghgill.github.io/primemathstutoring/`.

### Connecting your domain

1. In **Settings → Pages → Custom domain**, type your domain (for example `www.primemathstutoring.co.uk`) and save. GitHub adds a `CNAME` file to the repository for you.
2. Log in to wherever you bought the domain and add these DNS records:
   - Four **A** records for the bare domain (`@`) pointing to `185.199.108.153`, `185.199.109.153`, `185.199.110.153` and `185.199.111.153`.
   - One **CNAME** record for `www` pointing to `harmaansinghgill.github.io`.
   - Delete any old A or CNAME records left over from the previous website builder.
3. DNS changes can take from a few minutes to a day to come through. Once GitHub shows the domain as working, tick **Enforce HTTPS**.

If you own both the `.co.uk` and the `.com`, point the second one at the first using your registrar's "domain forwarding" setting.

## Common edits

**Prices** (currently £25 KS3 and GCSE, £27.50 GCSE Further Maths, £30 A-level Maths, £35 A-level Further Maths) appear in four places in `index.html`: the "At a glance" box near the top, the price table, the "How much does it cost?" FAQ and the `priceRange` line near the top of the file. Search the file for `£` to find them all.

**Your photo:** the round picture in the About section shows the logo for now. To use a photo instead, save it as `images/harmaan.jpg` (square, at least 400 × 400 pixels), then in `index.html` find `<div class="avatar"` and replace everything inside it with `<img src="images/harmaan.jpg" alt="">`.

**The discount line:** search for `discount` in `index.html`. It appears in the prices section and in the FAQ.

## Getting form messages in your email

The booking form (`book.html`) and the question form (`contact.html`) are built into the site. Neither sends until every required box is filled in properly: on the booking form that's the student's name, email, phone, year group and subject. They send through **Web3Forms**, a free service (250 messages a month) that emails each submission to you. It's set up: the access key is in `site.js`. To send form emails somewhere else, get a new key for that address and replace it.

1. Go to https://web3forms.com, enter your **personal email** and click **Create Access Key**.
2. Check your inbox for the access key (a long code).
3. In `site.js`, search for `PASTE-YOUR-ACCESS-KEY-HERE` and replace it with your key, keeping the quote marks.
4. Submit a test booking on the live site and check it arrives. Look in spam the first time, and mark it "not spam".

Each email shows the subject "New booking: free intro session" or "New question from the website". Hitting **Reply** replies straight to the parent or student.

## Setting up hello@primemathstutoring.co.uk

The contact page shows `hello@primemathstutoring.co.uk`. To make that address forward to your personal email:

- **If your domain company offers email forwarding** (most do, including GoDaddy, Namecheap, 123 Reg and IONOS): find "Email forwarding" in your domain settings and forward `hello@` to your personal address.
- **If not**, use **Cloudflare Email Routing**, which is free: add your domain to Cloudflare, open **Email → Email Routing**, and create a rule sending `hello@` to your personal address. Cloudflare walks you through the DNS records it needs.

If your main domain turns out to be `.com`, change `primemathstutoring.co.uk` in `contact.html` (the email link) and in `site.js` (the `CONTACT_EMAIL` line).

## Guides

The four guides (GCSE Maths, GCSE Further Maths, A-level Maths, A-level Further Maths) are written once and built into two forms: the public web pages in `guides/`, which stop after the opening sections, and full PDFs for students. The full text is deliberately **not** in this repository, because the repository is public. Keep the source files and PDFs you were sent somewhere private, and share the PDFs with students through the student area's Resources tab.

## Student area

The student area runs on the Supabase project **prime-maths-tutoring** (London): homework and hand-ins, marking, messages, notifications, and emails for new homework, due dates, marks and messages. See `portal-setup/README.md` for what it does, how to add students, and how to connect the email account.

## To-do list

- [x] Create the Supabase project, database and security rules, and connect the website
- [x] In Supabase: turn off "Allow new users to sign up", set the Site URL and Redirect URL, and create your own admin login
- [ ] Connect a Resend account so notifications are emailed (step 8 of `portal-setup/README.md`)
- [x] Upload the four guide PDFs as resources in the student area

- [x] Lessons moved from Zoom to Google Meet. If the platform changes again, search every page and `llms.txt` for `Google Meet`, including the structured data at the top of each level page and the "Are lessons online?" FAQ, which also feeds Google's copy of the FAQs.

- [x] Connect www.primemathstutoring.co.uk (see "Connecting your domain")
- [x] Get a Web3Forms access key (done: it's in `site.js`)
- [x] Set up email forwarding for `hello@primemathstutoring.co.uk` (see above)
- [ ] Add a photo of Harmaan
- [ ] Keep adding feedback to the carousel as it comes in (with permission)
- [ ] Add social media links to the footer, if you want them
- [ ] DBS checks for all tutors. Self-employed tutors apply for an Enhanced check through a DBS umbrella body: https://www.gov.uk/guidance/dbs-checks-for-self-employed-people-and-personal-employees
- [ ] Register the business
- [ ] Add a privacy policy page (the booking form collects children's details)
- [ ] Check whether you need to pay the ICO data protection fee once registered: https://ico.org.uk/for-organisations/data-protection-fee/

## Once a year: the exam countdown

The home page, GCSE page and A-level page count down to the first exam. Each date hides itself once it has passed. When the exam boards publish
the next summer's final timetables, change the dates in the `countdown` part of those three pages (and in `papers.js` for the student area).
