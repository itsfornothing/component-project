const axios = require('axios');

/**
 * Mailpit API client for interacting with http://localhost:8025/api/v1
 */
class MailpitClient {
  constructor(baseURL = 'http://localhost:8025/api/v1') {
    this.client = axios.create({
      baseURL,
      timeout: 5000,
    });
  }

  /**
   * Get all messages
   * @returns {Promise<Array>} Array of message objects
   */
  async getMessages() {
    const response = await this.client.get('/messages');
    return response.data.messages || [];
  }

  /**
   * Get a specific message by ID
   * @param {string} id - Message ID
   * @returns {Promise<Object>} Message object
   */
  async getMessage(id) {
    const response = await this.client.get(`/message/${id}`);
    return response.data;
  }

  /**
   * Search for messages by recipient email
   * @param {string} email - Recipient email address
   * @returns {Promise<Array>} Array of matching message objects
   */
  async getMessagesByRecipient(email) {
    const messages = await this.getMessages();
    return messages.filter((msg) => msg.To && msg.To.some((to) => to.Address === email));
  }

  /**
   * Search for messages by subject (partial match)
   * @param {string} subject - Subject text to search for
   * @returns {Promise<Array>} Array of matching message objects
   */
  async getMessagesBySubject(subject) {
    const messages = await this.getMessages();
    return messages.filter((msg) => msg.Subject && msg.Subject.includes(subject));
  }

  /**
   * Delete all messages
   * @returns {Promise<void>}
   */
  async deleteAllMessages() {
    await this.client.delete('/messages');
  }

  /**
   * Wait for a message to arrive
   * @param {Function} predicate - Function that returns true when the desired message is found
   * @param {number} timeout - Maximum time to wait in milliseconds
   * @param {number} interval - Time between polling attempts in milliseconds
   * @returns {Promise<Object>} The matching message
   */
  async waitForMessage(predicate, timeout = 15000, interval = 1000) {
    const startTime = Date.now();

    while (Date.now() - startTime < timeout) {
      const messages = await this.getMessages();
      const found = messages.find(predicate);
      if (found) {
        return found;
      }
      await new Promise((resolve) => setTimeout(resolve, interval));
    }

    throw new Error(`No matching message found within ${timeout}ms`);
  }
}

module.exports = { MailpitClient };
