// What differs between the two businesses (SEAFORM.md). Every list that used
// to be Tostem's alone is read from here, so a screen never has to ask which
// business it is on. Fixed for the life of the page (see LOADED_BUSINESS).
//
// The stage lists are also enforced in the database
// (migration_seaform_live.sql) - change both together.
import { LOADED_BUSINESS } from './business'

const CONFIGS = {
  tostem: {
    stages: ['calling', 'presentation', 'joinery_follow_up', 'rfq', 'quote_submission', 'negotiation', 'on_hold', 'won', 'lost'],
    sources: ['scanning', 'lixil', 'referral_other', 'referral_architect', 'showroom_walkin'],
    // The source whose leads a coordinator takes by phone and hands over with notes.
    handoffSource: 'lixil',
    // A client meeting at this stage or later is an Old Meeting.
    oldMeetingFrom: 'rfq',
    // Stages that read as "Quoted" whether or not the quote-sent box is ticked.
    quotedStages: ['quote_submission', 'negotiation'],
    rfqDesk: true,
    architectNetwork: true,
    offices: true,
    targets: true,
    joinery: true,
    // Won → token → Booked orders (POST-SALES.md). The database opens orders
    // for Tostem leads only (orders_from_won).
    postSales: true,
  },
  seaform: {
    stages: ['calling', 'site_survey', 'presentation', 'design_development', 'design_review', 'quote_submission', 'negotiation', 'on_hold', 'won', 'lost'],
    sources: ['scanning', 'referral_other', 'referral_architect', 'showroom_walkin', 'seaform'],
    handoffSource: 'seaform',
    oldMeetingFrom: 'design_review',
    quotedStages: ['quote_submission', 'negotiation'],
    rfqDesk: false,
    architectNetwork: false,
    offices: false,
    targets: false,
    joinery: false,
    postSales: false,
  },
}

export const CONFIG = CONFIGS[LOADED_BUSINESS]
export const DEFAULT_STAGE = CONFIG.stages[0]
