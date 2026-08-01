// Cypress support file
// You can read more here: https://on.cypress.io/configuration

/// <reference types="cypress" />

// Login command - Frappe Desk login
// Login command - Dynamic local and Frappe Cloud OAuth login
Cypress.Commands.add('login', (username, password) => {
  const user = username || Cypress.env('consoleUsername') || 'iyyarnarr@alphaworkz.com';
  const pass = password || Cypress.env('consolePassword') || 'Auroville!@#';
  const siteRoot = Cypress.config('baseUrl').replace(/\/dash\/?$/, '');
  
  // Visit the base site URL (which will either load dash, redirect to oauth, or need a visit to /login)
  cy.visit(siteRoot);
  
  // Give it a moment to handle redirects and check where we end up
  cy.url().then((url) => {
    if (url.includes('frappe.cloud') || url.includes('newspp.m') || url.includes('/login?redirect-to=')) {
      // We are on a remote/Frappe Cloud login page!
      const originUrl = new URL(url).origin;
      
      cy.origin(originUrl, { args: { user, pass } }, ({ user, pass }) => {
        // Clear and type credentials
        cy.get('#login_email', { timeout: 20000 }).should('be.visible').clear().type(user);
        cy.get('#login_password').should('be.visible').clear().type(pass);
        cy.get('button[type="submit"]:visible').first().click();
        
        // Wait and check if there's an OAuth Authorization page (with Allow/Authorize button)
        cy.get('body', { timeout: 30000 }).then(($body) => {
          if ($body.find('button:contains("Allow")').length > 0) {
            cy.contains('button', 'Allow').click();
          } else if ($body.find('button:contains("Authorize")').length > 0) {
            cy.contains('button', 'Authorize').click();
          }
        });
      });
    } else if (url.includes('/login')) {
      // Standard local login page
      cy.get('#login_email', { timeout: 15000 }).should('be.visible').clear().type(user);
      cy.get('#login_password').should('be.visible').clear().type(pass);
      cy.get('button[type="submit"]:visible').first().click();
    } else {
      // We are already logged in or on /dash!
      // If we are not on /dash, go there
      if (!url.includes('/dash')) {
        cy.visit(`${siteRoot}/login`);
        cy.get('#login_email', { timeout: 15000 }).should('be.visible').clear().type(user);
        cy.get('#login_password').should('be.visible').clear().type(pass);
        cy.get('button[type="submit"]:visible').first().click();
      }
    }
  });
});

// Wait for Frappe to load
Cypress.Commands.add('waitForFrappe', () => {
  cy.get('.frappe-routing', { timeout: 30000 });
  cy.window().its('frappe', { timeout: 10000 });
});
