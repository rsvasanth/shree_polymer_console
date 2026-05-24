// Cypress support file
// You can read more here: https://on.cypress.io/configuration

/// <reference types="cypress" />

// Login command - Frappe Desk login
Cypress.Commands.add('login', (username, password) => {
  const user = username || Cypress.env('consoleUsername');
  const pass = password || Cypress.env('consolePassword');
  const siteRoot = Cypress.config('baseUrl').replace(/\/dash\/?$/, '');
  
  cy.visit(`${siteRoot}/login`);
  cy.get('#login_email').clear().type(user);
  cy.get('#login_password').clear().type(pass);
  cy.get('button[type="submit"]:visible').first().click();
});

// Wait for Frappe to load
Cypress.Commands.add('waitForFrappe', () => {
  cy.get('.frappe-routing', { timeout: 30000 });
  cy.window().its('frappe', { timeout: 10000 });
});
