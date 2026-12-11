# Cuisines

Expo/React Native ordering app with a PHP and MariaDB API.

## Local configuration

- Copy `.env.example` to `.env` and set `EXPO_PUBLIC_API_URL` to the API address reachable by the device running Expo.
- Copy `api/config.example.php` to `api/config.php` and set the MariaDB credentials for your local XAMPP database.
- Keep `.env` and `api/config.php` local; they are excluded from Git.

Install dependencies with `npm install`, then start Expo with `npx expo start`.
