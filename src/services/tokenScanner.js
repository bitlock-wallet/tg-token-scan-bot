const axios = require("axios");

class TokenScanner {
  constructor() {
    this.dexscreenerAPI = "https://api.dexscreener.com/latest/dex";
    this.honeypotAPI = "https://honeypot.io/api";
    this.cache = new Map();
    this.cacheExpiry = 5 * 60 * 1000; // 5 minutes
  }

  async scanToken(network, tokenAddress) {
    const cacheKey = `${network}:${tokenAddress}`;

    // Check cache first
    if (this.cache.has(cacheKey)) {
      const cached = this.cache.get(cacheKey);
      if (Date.now() - cached.timestamp < this.cacheExpiry) {
        return cached.data;
      }
    }

    try {
      const [tokenData, honeypotData] = await Promise.all([
        this.getTokenData(network, tokenAddress),
        this.checkHoneypot(network, tokenAddress),
      ]);

      const result = {
        ...tokenData,
        honeypot: honeypotData,
        address: tokenAddress,
        scannedAt: new Date().toISOString(),
      };

      // Cache the result
      this.cache.set(cacheKey, {
        data: result,
        timestamp: Date.now(),
      });

      return result;
    } catch (error) {
      // Let the original error bubble up without wrapping it
      throw error;
    }
  }

  async getTokenData(network, tokenAddress) {
    try {
      let searchAddress = tokenAddress;

      // For Solana, search by token address
      if (network === "solana" || network === "sol") {
        console.log(`${this.dexscreenerAPI}/search/?q=${tokenAddress}`);

        const response = await axios.get(
          `${this.dexscreenerAPI}/search/?q=${tokenAddress}`
        );
        const pairs = response.data.pairs;

        if (!pairs || pairs.length === 0) {
          throw new Error("Token not found");
        }

        // Find the best pair (highest liquidity or volume)
        const bestPair = pairs.sort((a, b) => {
          const aLiq = parseFloat(a.liquidity?.usd || 0);
          const bLiq = parseFloat(b.liquidity?.usd || 0);
          return bLiq - aLiq;
        })[0];

        `${this.dexscreenerAPI}/tokens/${tokenAddress}`;
        return this.parseTokenData(bestPair, network);
      }

      // For other networks, use token address directly
      console.log(`${this.dexscreenerAPI}/tokens/${tokenAddress}`);

      const response = await axios.get(
        `${this.dexscreenerAPI}/tokens/${tokenAddress}`
      );
      const pairs = response.data.pairs;

      console.log("Pairs", response.data);
      if (!pairs || pairs.length === 0) {
        throw new Error("Token not found");
      }

      const bestPair = pairs[0];
      return this.parseTokenData(bestPair, network);
    } catch (error) {
      if (error.response?.status === 404) {
        throw new Error("Token not found");
      }
      if (error.message === "Token not found") {
        throw error; // Don't wrap our own errors
      }
      throw new Error("Network connection error");
    }
  }

  parseTokenData(pair, network) {
    const token = pair.baseToken;
    const quote = pair.quoteToken;

    return {
      name: token.name || "Unknown",
      symbol: token.symbol || "UNKNOWN",
      price: parseFloat(pair.priceUsd || 0),
      fdv: parseFloat(pair.fdv || 0),
      marketCap: parseFloat(pair.marketCap || 0),
      liquidity: parseFloat(pair.liquidity?.usd || 0),
      volume24h: parseFloat(pair.volume?.h24 || 0),
      priceChange24h: parseFloat(pair.priceChange?.h24 || 0),
      priceChange1h: parseFloat(pair.priceChange?.h1 || 0),
      createdAt: pair.pairCreatedAt,
      dexId: pair.dexId,
      pairAddress: pair.pairAddress,
      holders: pair.info?.holders || null,
      websites: pair.info?.websites || [],
      socials: pair.info?.socials || [],
      rank: pair.rank || null,
      network: pair.chainId,
    };
  }

  async checkHoneypot(network, tokenAddress) {
    try {
      // Different networks use different honeypot checking methods
      let apiUrl;

      switch (network.toLowerCase()) {
        case "ethereum":
        case "eth":
          apiUrl = `https://api.honeypot.is/v2/IsHoneypot?address=${tokenAddress}`;
          break;
        case "bsc":
        case "binance":
          apiUrl = `https://api.honeypot.is/v2/IsHoneypot?address=${tokenAddress}&chainID=56`;
          break;
        case "polygon":
        case "matic":
          apiUrl = `https://api.honeypot.is/v2/IsHoneypot?address=${tokenAddress}&chainID=137`;
          break;
        case "arbitrum":
        case "arb":
          apiUrl = `https://api.honeypot.is/v2/IsHoneypot?address=${tokenAddress}&chainID=42161`;
          break;
        case "base":
          apiUrl = `https://api.honeypot.is/v2/IsHoneypot?address=${tokenAddress}&chainID=8453`;
          break;
        case "solana":
        case "sol":
          // Solana honeypot checking might need different approach
          return {
            isHoneypot: false,
            honeypotReason: null,
            simulationSuccess: true,
            note: "Solana honeypot detection not fully supported",
          };
        default:
          return {
            isHoneypot: false,
            honeypotReason: null,
            simulationSuccess: true,
            note: "Network not supported for honeypot detection",
          };
      }

      const response = await axios.get(apiUrl, {
        timeout: 10000,
        headers: {
          "User-Agent": "TelegramBot/1.0",
        },
      });

      // Parse the correct response structure from honeypot.is API
      const data = response.data;

      return {
        isHoneypot: data.honeypotResult?.isHoneypot || false,
        honeypotReason: data.summary?.flags?.join(", ") || null,
        simulationSuccess: data.simulationSuccess || false,
        buyTax: data.simulationResult?.buyTax || 0,
        sellTax: data.simulationResult?.sellTax || 0,
        transferTax: data.simulationResult?.transferTax || 0,
        riskLevel: data.summary?.riskLevel || 0,
        risk: data.summary?.risk || "unknown",
        holderAnalysis: {
          totalHolders: data.token?.totalHolders || 0,
          successfulHolders: data.holderAnalysis?.successful || 0,
          failedHolders: data.holderAnalysis?.failed || 0,
          averageTax: data.holderAnalysis?.averageTax || 0,
        },
      };
    } catch (error) {
      console.warn("Honeypot check failed:", error.message);
      return {
        isHoneypot: false,
        honeypotReason: "Check failed",
        simulationSuccess: false,
        error: error.message,
      };
    }
  }

  formatAge(createdAt) {
    if (!createdAt) return "Unknown";

    const now = Date.now();
    const created = new Date(createdAt).getTime();
    const diffMs = now - created;

    const minutes = Math.floor(diffMs / (1000 * 60));
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);

    if (days > 0) return `${days}d`;
    if (hours > 0) return `${hours}h`;
    return `${minutes}m`;
  }

  formatNumber(num, decimals = 1) {
    if (num === null || num === undefined) return "N/A";

    if (num >= 1e9) {
      return `$${(num / 1e9).toFixed(decimals)}B`;
    }
    if (num >= 1e6) {
      return `$${(num / 1e6).toFixed(decimals)}M`;
    }
    if (num >= 1e3) {
      return `$${(num / 1e3).toFixed(decimals)}K`;
    }

    return `$${num.toFixed(decimals)}`;
  }
}

module.exports = { TokenScanner };
