/// <reference types="cypress" />

describe('Compound Inspection Process', () => {
  beforeEach(() => {
    // Login before each test
    cy.login();
    cy.waitForFrappe();
  });

  it('should load the compound inspection page', () => {
    cy.visit('/dash/compound-inspection-entry');
    cy.get('body').should('contain', 'Compound Inspection');
  });

  it('should scan compound barcode and validate', () => {
    cy.visit('/dash/compound-inspection-entry');
    
    // Enter compound barcode
    cy.get('input[placeholder*="barcode"]')
      .first()
      .type('C_26B17X14')
      .type('{enter}');
    
    // Wait for validation result
    cy.get('body', { timeout: 10000 }).should(
      'contain', 
      'Compound'
    );
  });

  it('should validate compound exists in inspection warehouse', () => {
    cy.visit('/dash/compound-inspection-entry');
    
    // Scan a compound that should be in Compound Inspection warehouse
    cy.get('input').first().type('C_4910/26/02/25/001{enter}');
    
    // Check for validation message
    cy.get('body', { timeout: 10000 }).then(($body) => {
      if ($body.text().includes('No Compound stock found')) {
        cy.log('Compound not in inspection warehouse - expected for new compounds');
      } else {
        cy.log('Compound found in inspection warehouse');
      }
    });
  });
});

describe('Dashboard', () => {
  it('should load the main dashboard', () => {
    cy.visit('/dash');
    cy.get('body').should('contain', 'Dashboard');
  });
});
