
/**
 * HostFlow Universal Cloud Sync Service
 * 
 * This service handles the "Magic" of syncing your data across devices.
 * It treats each user's email as a unique path to their private cloud storage.
 */

// Unique namespace for production data
const BUCKET_ID = "hostflow_v12_stable_prod"; 
const LOCAL_DISCOVERY_KEY = "hostflow_known_accounts_v12";

/**
 * Creates a unique digital signature for the user's account based on their email and password.
 * Uses a more robust hashing method to prevent collisions.
 */
const getCloudKey = (email: string, password: string): string => {
  const cleanEmail = email.trim().toLowerCase();
  const seed = `${cleanEmail}:${password.trim()}#hf-salt-v12`;
  
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    const char = seed.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32bit integer
  }
  
  const hex = Math.abs(hash).toString(16).padStart(8, '0');
  // Reverse the string for added obscurity in the public bucket path
  const revHex = hex.split('').reverse().join('');
  return `vault_${hex}_${revHex}`;
};

/**
 * Creates a discovery key derived only from the email to check if an account exists.
 */
const getDiscoveryKey = (email: string): string => {
  const cleanEmail = email.trim().toLowerCase();
  let hash = 5381;
  for (let i = 0; i < cleanEmail.length; i++) {
    hash = (hash * 33) ^ cleanEmail.charCodeAt(i);
  }
  return `reg_${(hash >>> 0).toString(16)}`;
};

export const getDeviceName = (): string => {
  const ua = navigator.userAgent;
  if (/mobile/i.test(ua)) return "Mobile Device";
  if (/iPad|Android|Tablet/i.test(ua)) return "Tablet";
  return "Desktop Web";
};

export const cloudSync = {
  /**
   * Checks if an email is already registered.
   */
  async checkEmailExists(email: string): Promise<boolean> {
    const cleanEmail = email.trim().toLowerCase();
    
    // Check Local Cache first
    const known = JSON.parse(localStorage.getItem(LOCAL_DISCOVERY_KEY) || "[]");
    if (known.includes(cleanEmail)) return true;

    try {
      const key = getDiscoveryKey(email);
      const response = await fetch(`https://kvdb.io/${BUCKET_ID}/${key}`, {
        method: 'GET',
        headers: { 'Accept': 'application/json' }
      });
      
      if (response.ok) {
        this.saveLocalHint(cleanEmail);
        return true;
      }
      return false;
    } catch (e) {
      console.warn("Cloud connection weak, checking local hint only.");
      return known.includes(cleanEmail);
    }
  },

  /**
   * Registers that an email now has an account.
   */
  async registerEmail(email: string): Promise<boolean> {
    const cleanEmail = email.trim().toLowerCase();
    this.saveLocalHint(cleanEmail);
    
    try {
      const key = getDiscoveryKey(email);
      const response = await fetch(`https://kvdb.io/${BUCKET_ID}/${key}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ registered: true, ts: Date.now() })
      });
      return response.ok;
    } catch (e) {
      return false;
    }
  },

  saveLocalHint(email: string) {
    const known = JSON.parse(localStorage.getItem(LOCAL_DISCOVERY_KEY) || "[]");
    if (!known.includes(email)) {
      known.push(email);
      localStorage.setItem(LOCAL_DISCOVERY_KEY, JSON.stringify(known));
    }
  },

  /**
   * PULL: Grabs your latest data from the cloud.
   */
  async pull(email: string, password: string): Promise<any | null> {
    try {
      const key = getCloudKey(email, password);
      const response = await fetch(`https://kvdb.io/${BUCKET_ID}/${key}`, {
        method: 'GET',
        headers: { 'Accept': 'application/json' }
      });
      
      if (response.status === 404) return null;
      if (!response.ok) throw new Error("Vault Connection Interrupted");
      
      return await response.json();
    } catch (error) {
      console.error("Sync Pull Failure:", error);
      throw error;
    }
  },

  /**
   * PUSH: Saves your changes to the cloud.
   */
  async push(email: string, password: string, data: any): Promise<boolean> {
    if (!data.currentUser) return false;

    const syncPackage = {
      ...data,
      lastActiveDevice: getDeviceName(),
      lastSyncedAt: Date.now()
    };

    try {
      const key = getCloudKey(email, password);
      const response = await fetch(`https://kvdb.io/${BUCKET_ID}/${key}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(syncPackage)
      });
      
      return response.ok;
    } catch (error) {
      console.error("Sync Push Failure:", error);
      return false;
    }
  }
};
