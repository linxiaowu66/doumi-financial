## ADDED Requirements

### Requirement: Landing page leads with household strategy
The public landing page MUST present the household asset strategy as its primary story and MUST only use placeholder members and sample figures.

#### Scenario: Visitor opens the landing page
- **WHEN** an anonymous visitor opens `/`
- **THEN** the hero and the first section describe the household asset strategy, with sample data clearly labeled

### Requirement: Configurable site links
Author and project links MUST be defined in one configuration module so deployers can change them without editing page markup.

#### Scenario: Deployer changes links
- **WHEN** a deployer edits the site link configuration
- **THEN** the landing page header, footer and sign-in page use the new links
