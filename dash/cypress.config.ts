import { defineConfig } from "cypress";

export default defineConfig({
  e2e: {
    // Base URL - Frappe Desk with Dash app
    baseUrl: "http://smartscreen.local:8000/dash",
    
    // Support file
    supportFile: "cypress/support/e2e.js",
    
    // Spec files location
    specPattern: "cypress/e2e/**/*.cy.{js,jsx,ts,tsx}",
    
    // Video & screenshots
    video: false,
    screenshotOnRunFailure: true,
    
    // Viewport
    viewportWidth: 1280,
    viewportHeight: 720,
    
    // Default timeout
    defaultCommandTimeout: 10000,
    
    // retries
    retries: {
      runMode: 2,
      openMode: 0,
    },
    
    // Environment variables
    env: {
      consoleUsername: "Administrator",
      consolePassword: "admin",
    },
  },
  
  // Component testing (if needed later)
  component: {
    devServer: {
      framework: "react",
      bundler: "vite",
    },
  },
});
