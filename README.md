# Cuisines

Cuisines is a mobile-first restaurant ordering and delivery app. Customers can browse restaurants and dishes, place orders, and follow order progress. Restaurant owners, administrators, kitchen staff, and riders each have tools for the parts of the order workflow they manage.

## Features

- **Customers:** Browse restaurants and menus, search by cuisine, manage a cart, choose delivery or pickup, provide contact and delivery details, and view order status.
- **Restaurant owners:** View business reports, create administrator and staff accounts, and reset account passwords.
- **Administrators:** Manage user approvals, verify and update order payment status, and view customer orders.
- **Kitchen staff:** See paid orders that need packing and advance them from received to preparing to ready.
- **Delivery riders:** View paid delivery orders, accept orders marked ready, open directions to the customer, and mark deliveries complete.
- **Location sharing:** Customers can share their location for delivery; riders can see customer coordinates and open map directions. Location access is requested while using the app.
- **Rider commission estimate:** The rider dashboard estimates commission at 10% of paid, non-cancelled delivery orders. It is an estimate, not an in-app payout.

### Payment status

The app does not currently connect to a mobile-money or card payment provider. Placing an order records it as unpaid; an administrator must verify payment and mark it paid before staff can pack it or a rider can dispatch it. Do not treat selecting a payment method as proof of payment.

## Technology

- Expo SDK 58, React Native, and TypeScript
- PHP JSON API in `api/`
- MariaDB/MySQL database, suitable for a local XAMPP setup
- Expo Location for foreground location sharing

## Local development

### Requirements

- Node.js and npm
- PHP and MariaDB/MySQL (XAMPP can provide these)
- A device or emulator with access to the computer hosting the API

### Set up the API

1. Place the project in XAMPP's `htdocs` directory so the API is available at `/Cuisines/api`.
2. Start Apache and MariaDB from the XAMPP Control Panel.
3. Create a MariaDB database named `cuisines` using phpMyAdmin or the MariaDB command line.
4. Copy `api/config.example.php` to `api/config.php` and set the database host, name, username, and password for your environment.

The API initializes its tables when it runs. The database itself must exist first.

### Set up and start the app

From the project directory:

```sh
npm install
```

Copy `.env.example` to `.env` and set `EXPO_PUBLIC_API_URL` to the API's base URL, ending in `/Cuisines/api`. For example:

```env
EXPO_PUBLIC_API_URL=http://localhost/Cuisines/api
```

Use the computer's LAN IP address instead of `localhost` when testing from a physical phone; `localhost` on the phone points back to the phone. The phone and development computer need network access to each other.

Start Expo:

```sh
npx expo start
```

Scan the Expo QR code with Expo Go, or press `a` to open an Android emulator. Available package scripts also include `npm run android`, `npm run ios`, and `npm run web`.

## Configuration and data

- `.env` holds the app's API URL.
- `api/config.php` holds local database connection settings.
- Both files are excluded from Git. Use `.env.example` and `api/config.example.php` as templates, and never commit real passwords or tokens.
- The API includes starter restaurant and menu data for an empty database.
- Orders, payment status, account roles, and delivery status are stored by the API in MariaDB/MySQL.

## Project layout

```text
App.tsx                  Mobile app screens and workflows
app.json                 Expo app and native-module configuration
api/index.php            PHP API and database initialization
api/config.example.php   Safe template for local DB configuration
assets/dishes/           Dish photography used by the app
```
