# Run MB Attendance on your Windows computer (test setup)

Takes about 15 minutes. You need internet. The database is a free Supabase project in the cloud, so you don't install a database on your PC.

## 1. Install the tools (one time)
1. **Node.js**: go to https://nodejs.org, download the **LTS** installer, and run it with the default options.
2. **Git**: go to https://git-scm.com/download/win, download it, and run it with the default options.

## 2. Create the free database
1. Go to https://supabase.com, sign up, and click **New project**. Pick region **Singapore**, set a database password, and write the password down.
2. When the project is ready, open **SQL Editor** in the left menu, then click **New query**.
3. Open each of these files from the GitHub repo (`supabase` folder), paste its contents into the editor, and click **Run**, in this order:
   1. `supabase/migrations/0001_init.sql`
   2. `supabase/migrations/0002_manual_punches.sql`
   3. `supabase/migrations/0003_accounts.sql`
   4. `supabase/migrations/0004_employee_profiles.sql`
   5. `supabase/migrations/0005_scheduling.sql`
   6. `supabase/migrations/0006_deduction_remarks.sql`
   7. `supabase/seed.sql` (demo data: 15 stores and 80 employees. Skip this file if you want to start empty.)
4. Click **Connect** at the top of the page. Under **Session pooler**, copy the URI. It looks like
   `postgresql://postgres.xxxx:[YOUR-PASSWORD]@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres`
   (port **5432**). Don't use the *Transaction pooler* (port 6543): pages can hang with it.

## 3. Download and start the app
Open **PowerShell** from the Start menu and run these lines one at a time:

```powershell
cd $HOME\Documents
git clone https://github.com/savertech/mb-attendance-payroll.git
cd mb-attendance-payroll
git checkout phase-3-payroll
npm install
copy .env.example .env.local
notepad .env.local
```

If Git asks you to sign in to GitHub, sign in with the browser window it opens.

In Notepad, set these three lines, then save and close:
```
DATABASE_URL=<the URI from step 2.4, with your database password in place of [YOUR-PASSWORD]>
ADMIN_PASSWORD=<password for your first sign-in as admin>
SESSION_SECRET=<any random text, at least 16 characters>
```

Then build and start the app (the build takes a minute or two):
```powershell
npm run build
npm start
```
Open http://localhost:3000 and sign in with username `admin` and your `ADMIN_PASSWORD`. That creates your admin account. Then click your name (top right) to change your password, and use **Settings → Accounts** to create logins for other people. Keep the PowerShell window open while you use it; press Ctrl+C to stop. (`npm run dev` also works and reloads on code changes, but it is slower.)

## 4. Try the time clock from a phone (optional)
1. Your phone must be on the same Wi-Fi as the PC. In PowerShell, run `ipconfig` and note the **IPv4 Address**, for example 192.168.1.20.
2. On the phone, open `http://192.168.1.20:3000`. If Windows asks about the firewall, click **Allow** for private networks.
3. Sign in, open a store, then **Manual time entry, PINs and time clock**. Set a PIN for an employee, tap **Use this device as the store time clock**, and sign out. Now clock in with that employee's ID and PIN.

## Next time
Open PowerShell and run:
```powershell
cd $HOME\Documents\mb-attendance-payroll
npm start
```

## Updating to the latest version
1. Run any new SQL file in `supabase/migrations` (for example `0006_deduction_remarks.sql`) in Supabase's **SQL Editor**, once.
2. In PowerShell:
```powershell
cd $HOME\Documents\mb-attendance-payroll
git pull
npm install
npm run build
npm start
```
Stop the running app first (Ctrl+C in its window). The new version only shows after `npm run build`.

## If your demo data has two employees with the same name
Databases loaded with an older `seed.sql` have demo employees E0049–E0080 sharing names with E0001–E0032. Run `supabase/fix-duplicate-sample-names.sql` once in the SQL Editor: it gives those demo employees new first names and keeps all their records.

## If pages hang or load forever
Check `DATABASE_URL` in `.env.local`: it must use the **Session pooler** address ending in `:5432/postgres`, not `:6543`. Change it, then stop the app and run `npm start` again.
