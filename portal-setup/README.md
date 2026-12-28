# The student area

The student area at **primemathstutoring.co.uk/portal** runs on **Supabase**, a free service that handles logins, the database, file storage and the emails. Until it's connected, the page shows "Coming soon", so nothing breaks while it's set up.

**Done already:** the project **prime-maths-tutoring** (London) is set up with everything below, apart from the email account in step 8. The website is connected.

## What it does

The menu is down the side on a computer. On a phone it's a bar along the bottom, with the less common pages under **More**.

**Students**
- **Today**, the first page: their next lesson with its Join button, homework to do, anything just marked, and new messages.
- **Homework**, sorted into **To do**, **Handed in** and **Marked**. Each piece shows when it's due ("Due in 3 days", "Due tomorrow", "Missing"), the worksheet, and any questions to mark themselves.
- **Handing in**: PDFs or photos, a note for the tutor, and their self-mark score. They can add more files (for example, photos of their marking) or remove a wrong one until it's marked.
- **Marks and feedback**: their own marking, the tutor's marking and the total.
- **Comments** under each piece of homework, and a **Messages** tab for talking to their tutor, with photos and files.
- **Past papers**: they pick their exam once, then tick off each paper and add their score. It shows what's left, their average, and how many days until each exam.
- **Resources**: slides, notes and the full guides, in folders, with a search box that looks through titles, descriptions and folder names.
- **Can't make it?** on their next lesson card: pick the lesson, say why, and add a note. They're told straight away how much notice that is, and whether it could still be charged. They can undo it until the lesson starts.
- **The bell** at the top: everything new, in one list.
- **Settings**: which emails they get, and their password.

**Tutors and admins**
- **Today**, the first page: your next lesson, everything that needs doing (each one opens the right place), and your next 7 days.
- **Homework**: set it (with a worksheet, self-marking and answers), see who has handed in, mark it, change a due date, and comment on each student's work.
- **Homework**, then **To mark**: everything handed in and waiting, oldest first. Tap one to open it and mark it.
- **Messages**: every student's conversation, with unread counts.
- **Intro calls**: every free intro call booked on the website, with the family's details, a place for notes from the call, and buttons to mark it done, a no show or cancelled. Underneath, **My intro hours**: a week grid to close a slot or open an extra one, your usual weekly hours, your own Google Meet link for intro calls, and a switch to stop taking intros (for holidays).
- **Students**: name, subjects, their tutor, a parent or guardian to email updates to, and private tutor notes that students never see. Each card also has the student's **Past papers**, which tutors can fill in for them.
- **Resources** and **Settings**.

**Emails and notifications** (everyone can turn each kind off in Settings)

| When | Who hears |
|---|---|
| Homework is set | The student (and their parent, if turned on) |
| 7 days, 3 days and 1 day before it's due, if not handed in | The student (parents get the 3 day and 1 day ones) |
| The day after it was due, if it's still missing | The student, their parent and their tutor |
| It's handed in | Their tutor |
| A family books an intro call on the website | The tutor it was given to |
| Straight after an intro call is booked, the day before, and about an hour before | The family (see "Fewer no-shows" below) |
| It's marked | The student and their parent, with the mark |
| A message or comment is sent | The other side (never parents) |
| A student cancels a lesson | Their tutor, with the reason and how much notice they gave (always emailed) |
| A tutor cancels a future lesson | The student (always emailed) |

Each person gets at most one email every couple of minutes, listing everything new, with a button straight to it. Several messages in a row are grouped into one notice. Reminders go out at about 4pm UK time.

"Their tutor" is the tutor chosen for them in the Students tab. If none is chosen, whoever set the homework hears; otherwise every admin.

## How it's built

| File | What it is |
|---|---|
| `schema.sql` | Part 1: people, homework, hand-ins, self-marking, resources, private file storage, and the security rules |
| `messages-and-notifications.sql` | Part 2: tutors and parents, messages, notifications, email settings, tutor notes and due date reminders |
| `functions/send-emails/index.ts` | The email sender (a Supabase Edge Function) |
| `email-schedule.sql` | Part 3: runs the email sender every couple of minutes, and the reminders every day |
| `intro-bookings.sql` | Part 4: booking free intro calls. Tutors' hours, bookings, and the two things the booking page is allowed to do: list free times, and book one |
| `google-meet.sql` | Part 5: weekly lessons and automatic Google Meet links (the connection, the lessons table, the two-minute check) |
| `functions/google-meet/` | The Edge Function that talks to Google Calendar |
| `intro-handover.sql` | Part 7: tutors share out intro calls (take a call, or ask the others to cover one) |
| `intro-reminders.sql` | Part 6: fewer no-shows. Notes which WhatsApp reminders have been sent, and when the family's intro emails are due |
| `payments.sql` | Part 8: paying for lessons. Prices, each family's Stripe details (only the last four digits), the lesson register and the charging schedule |
| `functions/payments/` | The Edge Function that talks to Stripe |
| `cancellations.sql` | Part 9: cancelling lessons. When they told us, why, and whether the tutor chose to charge it as a late cancellation |
| `resource-folders.sql` | Part 10: folders for resources (each file has a folder path, like A level/Pure/Integration) |
| `intro-accounts.sql` | Part 11: links an intro booking to the account made from it |
| `account-review.sql` | Part 12: on the 1st of each month, tells admins about any student account due for deletion (no lessons for 12 months), to match the privacy page |
| `free-lessons.sql` | Part 13: free lessons. "First lesson is free" on a weekly lesson marks it free in the register, and it's never charged |
| `tutor-library.sql` | Part 14: the tutor library. Slides, homework and lesson plans only tutors can see, shared with one student at a time |
| `meet-open.sql` | Part 15: Meet links that let people straight in, whichever account they're signed in to |
| `meet-hosts.sql` | Part 16: tutors host their own calls on their own Google account |
| `message-templates.sql` | Part 17: the messages under Resources, then Templates |
| `lesson-cover.sql` | Part 18: more than one tutor for a student, and another tutor taking one lesson |
| `free-lesson-credits.sql` | Part 19: free lessons owed, e.g. for recommending a friend. Set it on the student's card; the next lesson marked as happened uses one and isn't charged |
| `past-papers.sql` | Part 20: the past paper tracker. Which exams a student is taking, and the papers they've done with their scores |
| `charge-timing.sql` | Part 21: lessons are charged about an hour after they're confirmed |
| `functions/student-account/` | The Edge Function that makes a student's login from their intro booking, gives a new password, or deletes an unused account |

**How intro booking works.** The booking page (`book.html` and `booking.js`) asks for the family's details, then shows every free 30 minute slot for the next three weeks, from 24 hours ahead. A slot is free if at least one tutor who takes intros has it open and isn't already booked. When a family picks one, the call goes to whichever free tutor has had the fewest intros in the last 30 days, and that tutor gets a notification. Two people can never book the same tutor at the same time. The website can only see the times, never who is free or anyone's details. A copy of every booking also goes to the inbox through Web3Forms, as before. New tutors start with suggested hours (weekday evenings 5pm to 9pm, weekends 9am to 6pm) but aren't offered to families until they tick **Take intro calls** in the Intro calls tab, so they can set their real hours first.

The security rules mean each student only ever sees their own homework, work, messages and notifications. Students can't mark their own work, change a mark, or read anyone else's conversation, and only tutors can read tutor notes.

## Who takes each intro call

Every booking goes to a free tutor straight away (whoever has had the fewest intros lately), so no call is ever left with nobody. In the **Intro calls** tab every tutor sees everyone's calls (or just their own, with the **Mine** button), and each card says whose it is:

- **I'll take this one:** any tutor can take a call. It moves to them, the tutor it was with gets a notification, and within two minutes Google sends the family an updated invitation with the new tutor's name. The Meet link stays the same.
- **Can't make it? Ask the others:** the tutor it's with flags it. Every other tutor gets a notification, and the call goes to the top of their list marked "Can you take it?". It stays with the first tutor until someone takes it.

## Fewer no-shows at intro calls

Once a family books, three things remind them:

1. **The Google Calendar invitation**, sent by Google straight away from the connected account, with the Meet link. It asks them to click Yes.
2. **WhatsApp, sent by the tutor.** Open an upcoming call in the **Intro calls** tab, then **WhatsApp the family**: there are three buttons, and each opens WhatsApp with the message already written to the family's mobile. Check it, then press send:
   - **1. Confirm the booking:** send as soon as it's booked. It asks them to reply YES.
   - **2. Reminder:** send the day before, or that morning.
   - **They haven't joined:** send at the start time if nobody is there.
   A tick and the time show once a button has been used, so the other tutors can see it's done.
3. **Emails from us**, once Resend is connected (step 8): a confirmation a few minutes after booking, a reminder the day before, and one about an hour before. Each has a Join button and says to reply if the time no longer works. Each email has a window, so nothing old is sent late.

## Setting it up from scratch

You only need this if you ever start a new Supabase project. Everything is already done on the current one.

1. **Create the project.** At supabase.com, click **New project**: name `prime-maths-tutoring`, region **London**, plan **Free**.
2. **Add the database.** In **SQL Editor**, run `schema.sql`, then `messages-and-notifications.sql`, then `intro-bookings.sql`, then `google-meet.sql`.
3. **Turn off public sign-ups.** **Authentication**, then **Sign In / Providers**: turn off "Allow new users to sign up".
4. **Point emails back to the website.** **Authentication**, then **URL Configuration**: set the Site URL to `https://www.primemathstutoring.co.uk/portal`, and add the same address under Redirect URLs.
5. **Make your own account.** **Authentication**, then **Users**, then **Add user**: your email, a password, and tick **Auto Confirm User**. Then run this in the SQL Editor:

   ```sql
   update public.profiles set role = 'admin', full_name = 'Harmaan Gill' where email = 'your.email@example.com';
   ```

6. **Connect the website.** From **Project Settings**, then **API Keys**, copy the Project URL and the **publishable** key (`sb_publishable_...`) into the top of `portal.js`. Both are safe to publish. Never share a **secret** key.
7. **Add the email sender.** Deploy `functions/send-emails` as an Edge Function called `send-emails`, with "Verify JWT" turned **off** (it checks its own password instead). Then put your project's address into `email-schedule.sql` and run it.
8. **Connect an email account** (below).

## Step 8: connect an email account (to do)

Notifications already show under the bell. To also send them as emails, the student area needs an account with **Resend** (resend.com), which sends emails for websites. The free plan covers 3,000 emails a month and 100 a day.

1. **Sign up** at resend.com.
2. **Add your domain.** In Resend, open **Domains**, then **Add domain**, and enter `primemathstutoring.co.uk`. Region: **Ireland (eu-west-1)**.
3. **Add Resend's records in Namecheap.** Resend shows three or four DNS records (a DKIM record called `resend._domainkey`, plus an MX and a TXT record on `send`). In Namecheap, go to **Domain List**, then **Manage**, then **Advanced DNS**, and add each one exactly as shown. They don't touch your website or your hello@ forwarding.
4. Back in Resend, click **Verify**. It can take a few minutes, sometimes up to a few hours.
5. **Create an API key.** In Resend, open **API Keys**, then **Create API key**, with **Sending access** only.
6. **Give it to Supabase.** In Supabase, open **Edge Functions**, then **Secrets**, and add a secret named `RESEND_API_KEY` with the key as its value. (Or ask Claude to set it up: Supabase will ask you to type the key into its own page, so it never passes through the chat.)

Emails come from `notifications@primemathstutoring.co.uk`, and replies go to `hello@primemathstutoring.co.uk`.

**Password reset emails can use the same account.** In Supabase, open **Authentication**, then **Emails**, then **SMTP Settings**, turn on custom SMTP and enter:

| Setting | Value |
|---|---|
| Host | `smtp.resend.com` |
| Port | `465` |
| Username | `resend` |
| Password | your Resend API key |
| Sender email | `notifications@primemathstutoring.co.uk` |
| Sender name | `Prime Maths Tutoring` |

Then make the email look like the others: in **Authentication**, then **Emails**, then **Templates**, open **Reset password**,
set the subject to `Reset your Prime Maths Tutoring password`, and paste in the whole of
`email-templates/reset-password.html` (Source view). Keep `{{ .ConfirmationURL }}` exactly as it is.

Also check **Authentication**, then **URL Configuration**: Site URL `https://www.primemathstutoring.co.uk`, and
`https://www.primemathstutoring.co.uk/portal` listed under Redirect URLs, so the link opens the student area.

For a student whose account was made from their intro call, a tutor can also press **New password** on that call card.
Without custom SMTP, or in an emergency, reset it by running this in the SQL Editor:

```sql
update auth.users
set encrypted_password = extensions.crypt('NewTempPassword1', extensions.gen_salt('bf'))
where email = 'student@example.com';
```

## Step 9: automatic Google Meet links

Built and switched on in Supabase: `google-meet.sql` (part 5) and the `google-meet` Edge Function. It does
nothing until a Google account is connected. Once one is:

- every intro call gets its own Google Meet link and a calendar invitation (family and tutor), straight after booking;
- every weekly lesson (Tutor area, **Lessons** tab) becomes a weekly calendar event with one Meet link that stays the
  same every week, sent to the student, their parent (if added) and the tutor;
- students see "Your next lesson" with a **Join on Google Meet** button at the top of their homework;
- changing or stopping a lesson updates everyone's calendar; cancelling an intro call removes it.

The connected Google account's calendar is the school calendar, so use the account you run lessons from.

**One-off setup (about 15 minutes):**

1. **Google Cloud project.** Go to console.cloud.google.com, signed in with that Google account. Create a project
   called `Prime Maths Tutoring`.
2. **Turn on two APIs.** APIs and Services, Library: search "Google Calendar API", Enable. Then "Google Meet REST API", Enable.
3. **Consent screen.** Google Auth Platform (or OAuth consent screen): Get started. App name `Prime Maths Tutoring`,
   support email your own, audience **External**, contact email your own. Then under **Data access**, add the scope
   `.../auth/calendar.events` and `.../auth/meetings.space.settings`. Under **Audience**, press **Publish app** so it's "In production". (In "Testing" mode
   Google cuts the connection after 7 days.) You don't need Google's verification: only you sign in.
4. **The keys.** Clients (or Credentials), Create client, type **Web application**, name `Supabase`. Under
   **Authorised redirect URIs** add exactly:
   `https://ebakrrsdpwuhcdouiyep.supabase.co/functions/v1/google-meet`
   Create it, and keep the window with the Client ID and Client secret open.
5. **Put the keys in Supabase.** Supabase dashboard, Edge Functions, Secrets: add `GOOGLE_CLIENT_ID` and
   `GOOGLE_CLIENT_SECRET`. Never paste these anywhere else.
6. **Connect.** Log in to the student area as an admin, open **Lessons**, press **Connect Google**, choose the account,
   and allow calendar access. Google will warn "Google hasn't verified this app": press **Advanced**, then
   **Go to Prime Maths Tutoring**. It's your own app, so this is expected.

You're sent back to the Lessons tab with "Google Meet is connected". From then on the scheduler checks every two
minutes, and **Check for changes now** does it straight away.

**Who can join.** Every lesson and intro call is set to Google's "Open": anyone with the link goes straight in,
even if the account that owns the meeting isn't there. So a tutor can use any Google account. Keep the links to the
student area and the invitations. The Lessons tab says so if a link couldn't be opened, and it's tried again every ten minutes.

**Tutors hosting their own calls.** On free Google accounts only the account that owns a call can let someone in, and
people who aren't signed in to Google always have to ask. So every tutor should press **Connect my Google** in their
Lessons tab (any Google account works, it doesn't have to match their login; Google shows the same "hasn't verified"
page). From then on their lessons and intro calls are made on their account and they're the host. Lessons they already
have move across within a few minutes, with a new link and a new invitation to the family, but never within an hour of
the lesson. If an intro call is taken by a tutor who hosts on another account, the family gets a new link too. Until a
tutor connects, their calls stay on the main account.

If Google ever stops working (a password change can do it), the Lessons tab says "Google Meet needs reconnecting":
press **Reconnect Google**.

## Step 10: payments with Stripe

Families pay on Stripe's own page, so card and bank details never touch our website. We only keep what Stripe
sends back, like "Direct Debit, account ending 2345".

**How it works**

1. A student opens the **Payments** tab and presses **Set up payments** (or **Send the link to a parent**). A tutor
   can also get the link from the student's card in the **Students** tab and WhatsApp it to the parent.
2. On Stripe's page the family chooses **Direct Debit** (UK bank account), a card, Apple Pay or Google Pay.
3. After each weekly lesson the tutor is asked "Did Sam's lesson happen?" (a notification and a list at the top of the
   **Lessons** tab). Press **Yes, it happened** or **No, didn't happen**.
4. About an hour later, every lesson marked as happened is charged (or an hour after the family sets up payments, if that's later): price per hour times the lesson length.
   Lessons marked as didn't happen are never charged.
5. A Direct Debit takes about three working days to clear; the register shows "Direct Debit going through" until then.
   If a payment fails, the tutor and admins are told. An admin can **Try again**, or press **Don't charge**.
6. To refund a paid lesson, an admin presses **Refund** in the register.
7. **Lesson register and payments** (Lessons tab) shows an admin every tutor's lessons in two halves. **Active** is anything waiting to be
   confirmed or paid, with who confirmed it and when the payment goes out; **Charge now** takes it straight away. **Done** is
   paid, free, refunded, or cancelled without a charge.

**Cancellations** (Part 9, `cancellations.sql`)

What matters is how much notice they gave and why. Both are saved with the lesson.

- A student cancels from **Can't make it?** on their next lesson card. The time they press it is the notice time.
  Reasons: ill, family emergency, school event or trip, exams or revision, holiday, forgot or didn't turn up, something else.
- A tutor can record one too: **Cancel** on a lesson in **Next 7 days**, or **No, it was cancelled** on a lesson waiting
  in the register. The form asks **When did they tell you?** (say a WhatsApp at 3pm), so the notice is right. Tutors
  also have the reason **Tutor couldn't make it**.
- Each cancellation then waits under **Cancellations: charge or not?** in the Lessons tab, showing the notice, the
  reason and the note, with a suggestion:
  - 24 hours' notice or more: don't charge
  - ill or a family emergency: don't charge
  - the tutor cancelled: don't charge
  - anything else with less than 24 hours' notice, or none: charge
- The tutor always makes the final call: **Don't charge**, or **Charge as a late cancellation**. The fee box starts
  at the default fee and can be changed for that one lesson (up to the lesson price; £0 means not charged). It's
  taken about an hour later (never before the lesson time), and labelled "late cancellation" on the family's receipt.
- **The default fee** is set by an admin under **Lesson register and payments** in the Lessons tab: a percentage of the lesson price
  (100% to start with). Families see it in their Payments tab and when they cancel late. **It happened after all**
  and **Undo the cancellation** are there too.
- Families see all of this in their Payments tab, along with a line about the 24-hour rule.

**Prices** are set per student in the **Students** tab ("Price per hour"). A student with no price is never charged.

**Switching it on**

1. Stripe dashboard, **Developers**, then **API keys**: copy the **Secret key**.
2. Supabase dashboard, **Edge Functions**, then **Secrets**: add `STRIPE_SECRET_KEY` with that value. Never paste it
   anywhere else.
3. Stripe dashboard, **Settings**, then **Payment methods**: turn on **Bacs Direct Debit** (and Apple Pay and Google Pay).
4. While the key starts `sk_test_`, the portal shows "Test mode" and no real money moves. Test with sort code `10-88-00`
   and account number `00012345`, or the card `4242 4242 4242 4242` with any future date and any CVC.
5. When ready for real payments, finish activating the Stripe account, then swap the secret for the `sk_live_` key.
   Families who set up in test mode need to set up again.

## The tutor library

In the **Resources** tab, **Tutor library** holds every lesson's slides, homework and lesson plan. Only tutors and admins
can see it. **Shared with students** is what students can see.

- **Share** on a lesson lists the students. Tick Slides or Homework and it's in that student's Resources straight away,
  in a folder called Lessons. Untick to take it back. The lesson then says who has it.
- No copies are made, so replacing a file in the library updates it for everyone it's shared with.
- Lesson plans and tutor guides can never be shared. The database refuses, not just the page.
- **Checked and ready for students** can only be ticked by an admin. Until then, other tutors can open a lesson but not
  share it. A tutor can always share files they added themselves.
- **Add a file to the library** is at the bottom. Tutors can remove files they added; admins can remove any.

## Sharing a student between tutors

On the student's card in **Students**, tick other tutors under **Also taught by**. Untick to take one off. Taking off the main
tutor makes the next one the main tutor.

- Every one of their tutors has them under **My students**, and hears about messages, homework and cancellations.
- Any of them can teach any lesson. Pressing **I'll teach this one** beforehand is optional and tells the others and the student.
- Afterwards, each is asked if the lesson happened. Whoever taught it presses **I taught it**, and it counts as their hours.
- The student's page says "with Harmaan or Jeet". Families are charged the same.

## Another tutor taking one lesson

In **Lessons**, **Next 7 days**, press **Change tutor** on a lesson. It only changes that one date.

- **I'll teach this one**: any tutor can take any lesson. The student and their usual tutor are told.
- **Ask the other tutors**: the lesson shows for everyone with an **I'll teach this one** button until someone takes it.
- **Give it to**: the lesson's own tutor, or an admin, can pass it straight to someone.

The time, price and Meet link stay the same. The covering tutor is asked if it happened, and it counts as their hours. Google
still sees the usual account as the call's host, so students should be signed in to a Google account to go straight in.
To change a student's tutor for good, use **Change** on their weekly lesson, and **Tutor** on their card in Students.

## Maths and science

Prime Maths Tutoring and Prime Science Tutoring share this one student area. Someone who only does one goes straight into it. Someone who does both picks Maths or Science when they log in, and can swap at the top of the page. Each half shows only its own homework, resources, marking, library folders and students.

- **Students** get the subjects ticked on their card, plus the subject of any lesson they have.
- **Tutors** get the subjects ticked under **Teaches** on their own card in **Students**, plus the subject of any lesson they teach. Nothing ticked means maths.
- **Admins** always get both.
- Links from the science website use `/portal?for=science`, so the login page has the science name and colours.
- A library file belongs to science if its folder names a science (Biology, Chemistry, Physics or Science). Everything else is maths.

**Intro calls**: both websites use the same diary, so a tutor can't be booked for maths and science at once. Each tutor ticks which calls they take in **Intro calls**, under **My intro settings**, and everyone starts on maths only. The science website shows no times until someone ticks Science. Run `intro-areas.sql` before this `portal.js` goes live, or saving those settings fails. `tests/intro-areas.sh` checks it.

**Hopping between the websites**: the slim Maths and Science bar at the top of each page. On the maths pages it has the word `hidden` until the science website is live.

This is only about what's on show. Who is *allowed* to see something is still decided by the database rules. `tests/subjects.js` checks it.

## Past papers

Students have a **Past papers** tab. Tutors have the same thing at the bottom of each student's card in **Students**. It covers
GCSE Maths (AQA, Edexcel and OCR, Higher and Foundation), A level Maths and AS Maths (Edexcel, AQA, OCR A and OCR MEI). The tab stays
hidden until `past-papers.sql` has been run.

The papers and exam dates are in `papers.js`, and only this file needs changing to add more:

- **New papers**: once a board has put a series on its public website, add it to the end of its list, like `jun26` for June 2026. The
  newest ones are locked for schools until then, so students shouldn't see them here.
- **New exam dates**: add the next year once the board has published its **final** timetable. Until then the page says the dates
  aren't out yet. The 2027 dates were checked against each board's final timetable on 24 December 2026.

The page links to each board's own website for the papers. It doesn't store any.

Two tests check it, both with made-up people and nowhere near the live database: `tests/past-papers.sh` (who can see and change
what) and `tests/past-papers.js` (the page itself).

## Message templates

**Templates** (in the **Resources** tab) has a ready-written message for most things a tutor sends: after an intro call, payments, cancellations,
statements, hours, progress, reviews and the tricky ones.

- Choose the student (and the month, for statements and hours) and names, prices, times and lessons fill themselves in.
  Anything in [brackets] is for the tutor to fill in. The page counts what's left and asks before opening one with gaps.
- Nothing is sent from the page. It opens WhatsApp or email with the message in, or copies it.
- Hours and statements come from the lesson register, so mark lessons as happened first.
- Admins can change, add and delete templates. Untick **Ready for tutors to use** to keep one to admins only.
- The wording lives in the database, not in this public repository.

## Adding a student after their intro call

**The quick way:** in the **Intro calls** tab, press **Set up their account** on their call. Check the login email
(the student's or the parent's) and the parent's details, then **Create account**. It:

- makes their login (nothing is emailed) and shows a temporary password to copy into your welcome message;
- fills in their card from the booking: name, subject, tutor (whoever takes the call), the usual price for the level,
  the parent's details, and a tutor note with their year, exam board, grades and what the family said;
- gives you **Preview their student area**, to share your screen on the call and show them their own area;
- has **New password** if they lose it, and **Delete account** if they don't go ahead (only while the account is
  unused: no lessons, homework, messages or payments).

Then add their weekly lesson in the **Lessons** tab. The function uses Supabase's admin key, which Supabase gives
to Edge Functions itself; it never leaves Supabase.

**If they didn't book on the website:** in **Students**, open **Add a student**. It makes the login, fills in their card and shows
a temporary password once. Then add their weekly lesson.

To add another tutor, create their account the same way, then change their role to **Tutor** in the Students tab. They then set their hours in the **Intro calls** tab and tick **Take intro calls** when they're ready for bookings.

## Good to know

- **Free plan limits:** 1 GB of files, 50 MB per file, 500,000 Edge Function calls a month, which is plenty. Free projects pause after a week with no activity at all. If that happens, open the project in Supabase and click **Restore**.
- **Checking emails:** in the SQL Editor, `select title, email_status, emailed_at from notifications order by created_at desc limit 20;` shows what was sent. `sent` means delivered to Resend; `off` means that person turned that kind of email off; `not_configured` means there was no Resend key yet.
- **Data protection:** the student area stores students' names, emails, homework, messages and parents' emails. Add a privacy notice before you start using it with families.

## Changing the portal

After any change to `portal.js`, `papers.js` or `styles.css`, run `python3 portal-setup/stamp.py` before it goes live, so browsers fetch
the new files straight away. If the student area looks different, retake the website's pictures of it with `portal-setup/screenshots/take.js`.
