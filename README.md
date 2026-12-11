# Adrex

Address verification at checkout. Nigerian postcodes are checked live against the NIPOST digital postcode API; postcodes for 15 other countries are checked against bundled GeoNames data (format and existence only, not street level). Live at https://adrex-ng.vercel.app

Copy `.env.example` to `.env.local` and fill in the values to run it locally.

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/154faa78-e25b-4d83-ae93-bcde6306b607).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
