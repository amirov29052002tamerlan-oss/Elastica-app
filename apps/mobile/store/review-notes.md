# Letter to the reviewers

Paste the text below into App Store Connect → App Review Information → Notes, and into Play Console → App
content → App access. Replace the four values in angle brackets with the ones from the server settings; never commit them.
In the sign-in fields: user name = the phone, password = the code.

---

Elastica is the booking app of a women's stretching and fitness studio in Kazakhstan. Clients use it to see the class schedule, book a place in a class that takes place in the studio, see how many classes are left on their membership, and check in at the front desk.

SIGN-IN
The app uses a phone number and a one-time SMS code. The demo account does not need an SMS:

1. Phone: <REVIEW_LOGIN_PHONE>. The +7 prefix is already filled in, type the remaining 10 digits.
2. Tap the button to get a code. No SMS is sent for this number.
3. Code: <REVIEW_LOGIN_CODE>
   The account is an ordinary client with an active membership. The app opens in Russian or Kazakh; the language is changed in Profile (last tab).

WHAT TO TRY

- Schedule (2nd tab): open a class and book it.
- Home (1st tab): the booked class and the number of classes left. The booking can be cancelled there.
- Memberships (4th tab): the balance, its history and the catalog.
- Profile (5th tab): personal data, documents, account deletion.

QR SCANNER (center tab)
The camera reads a QR code shown on a tablet at the studio's front desk. The code is signed by our server and changes every 30 seconds, so it cannot be sent in advance, and it only works around the start of a booked class. A demo video of the full check-in: <VIDEO_LINK>. The camera is used for nothing else, no photo is saved or sent.

PAYMENTS
A membership gives access to in-person group classes at the studio. It unlocks no digital content or features in the app. Therefore it is paid for outside the app, in the Kaspi.kz payment app (App Review Guideline 3.1.3(e), goods and services outside of the app; on Google Play, a physical service such as a gym membership). We never receive card data. Please do not complete a real payment.

CLASS NAMES
One class in the schedule is called "Камасутра фитнес". It is an ordinary group class for flexibility and pelvic floor muscles, held in the studio's gym. The app contains no sexual content.

ACCOUNT DELETION
In the app: Profile → delete account (last item). On the web: https://<SITE_DOMAIN>/delete-account
Please delete the demo account only as the last step.

NOTIFICATIONS
Asked after the first booking. They are reminders and changes of booked classes. Studio news are sent only to clients who opted in separately.

The app gives no medical advice and connects to no health sensors.
