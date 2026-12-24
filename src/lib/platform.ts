const agent = navigator.userAgent;

export const WINDOWS = agent.includes("Windows");
export const LINUX = agent.includes("Linux") && !agent.includes("Android");
