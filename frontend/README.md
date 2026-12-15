# Authenticator frontend

Standalone Angular client with cookie-based authentication, reactive login and registration forms, and an in-memory auth mock for development.

The mock seeds `demo@authenticator.dev` with password `Password123!`. Its users and session are held in memory and reset on reload. It is enabled only in development builds.

## Development server

Install dependencies and start the development server from this directory:

```bash
npm install
npm start
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To create a production build, run:

```bash
npm run build
```

Build artifacts are written to `dist/authenticator-frontend/`.
