# Clocking, corrections and working-time exports

Use a device that allows clocking. When you sign in, choose **Clock in**, or **I'm not working** to
use the till without clocking in. During your shift, open **More** to start or end a break, open
**My hours** in **You**, or **Clock out**. Clocking out also signs you out.

## Fix a missing or incorrect time

Answer working-time questions when you choose **Clock in**, or in **My hours** on the till, which
opens on the day of a waiting question; **Answer later** clocks you in and asks again at your next
clock-in. For an automatic clock-out, choose
**That's right**, or **Fix my hours** to request another time. For a till use outside your
clocked hours, or a rota shift with no clock-in or clock-out, **I wasn't working** closes the
question and changes no hours. It answers only the till use or shift that question names: another
till use outside your clocked hours that day gets a question of its own. For another correction,
open **My hours**, select the day and choose **Fix my hours**. Enter the corrected times
and the reason, then send the request.

In the dashboard, open **Team** and choose **Approvals** to review requests and approve finished
days. If a manager proposes a change to your hours, review it in **Check your times** when you
next clock in, in **My hours** on the till, or in the dashboard's **My hours**, and accept it or
disagree. Sending a request and accepting a
manager's proposal are separate actions. Check the recorded day afterwards.

## Download the working-time record

In the dashboard's **Hours**, choose **Export working-time record**.

1. Set **From** and **To** to the first and last days you want. For all of October,
   choose 1 October and 31 October. For one day, choose the same date twice.
2. Choose **Everyone** or one person, and **Standard** or **Representatives**.
3. Choose **PDF** or **Excel (XLSX)**, then **Download**.

Use the access your account has been given. The export dialog's representative version is
a distinct choice; it does not give its reader access to other dashboard actions.

## Where the actions live

The [clock-in screen](../../apps/till/src/screens/till-clock-in-screen.ts),
[working-time questions](../../packages/workforce/src/hours-ui/attendance-questions.ts),
[hours approval queue](../../packages/workforce/src/hours-ui/hours-approval-queue.ts) with its
[till](../../apps/till/src/screens/till-hours-approval-screen.ts) and
[dashboard](../../apps/dashboard/src/screens/hours-approval-screen.ts) screens, the dashboard's
[Hours page](../../apps/dashboard/src/screens/attendance-corrections-screen.ts) and
[export dialog](../../apps/dashboard/src/widgets/attendance-export-dialog.ts) are the
current implementation references. See [staff accounts](../../apps/server/src/guide/en/staff.md)
for sign-in details and permissions.
