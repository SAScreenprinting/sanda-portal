// Designs S&A makes for a client wait for that client's approval before they can be added to a store.
export const CLIENT_REVIEW = 'Client Review';
export const CHANGES = 'Changes Requested';

/** True until the client has approved a design that needs their approval. */
export const awaitingClient = (product) => !!product?.needsClientApproval && !product?.clientApprovedAt;

export const clientLabel = (status) => (status === CLIENT_REVIEW ? 'Needs your approval' : status);
export const adminLabel = (status) => (status === CLIENT_REVIEW ? 'Waiting on client' : status);
