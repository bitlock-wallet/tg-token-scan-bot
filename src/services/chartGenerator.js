const { ChartJSNodeCanvas } = require("chartjs-node-canvas");
const axios = require("axios");

class ChartGenerator {
  constructor() {
    this.width = 1000;
    this.height = 600;
    this.dexscreenerAPI = "https://api.dexscreener.com/latest/dex";
    this.ohlcvAPI = "https://api.geckoterminal.com/api/v2"; // GeckoTerminal API for OHLCV data

    // Create chart renderer
    this.chartJSNodeCanvas = new ChartJSNodeCanvas({
      width: this.width,
      height: this.height,
      backgroundColour: "#0f172a", // Dark blue background similar to reference
      chartCallback: (ChartJS) => {
        // Register custom candlestick plugin
        this.registerCandlestickPlugin(ChartJS);

        // Configure Chart.js defaults
        ChartJS.defaults.color = "#64748b"; // Gray text
        ChartJS.defaults.font.family = "Arial, sans-serif";
        ChartJS.defaults.font.size = 11;
      },
    });
  }

  registerCandlestickPlugin(Chart) {
    Chart.register({
      id: "candlestick",
      beforeDatasetsDraw: (chart) => {
        const ctx = chart.ctx;
        const datasets = chart.data.datasets;

        datasets.forEach((dataset, datasetIndex) => {
          if (dataset.label && dataset.label.includes("Price")) {
            const meta = chart.getDatasetMeta(datasetIndex);
            const scale = chart.scales.y;

            dataset.data.forEach((dataPoint, index) => {
              if (!dataPoint || !meta.data[index]) return;

              const x = meta.data[index].x;
              const candleWidth = 8;
              const wickWidth = 1;

              // Get OHLC values
              const open = scale.getPixelForValue(dataPoint.o);
              const high = scale.getPixelForValue(dataPoint.h);
              const low = scale.getPixelForValue(dataPoint.l);
              const close = scale.getPixelForValue(dataPoint.c);

              // Determine colors
              const isGreen = dataPoint.c >= dataPoint.o;
              const bodyColor = isGreen ? "#10b981" : "#ef4444"; // Green up, red down
              const wickColor = isGreen ? "#10b981" : "#ef4444";

              // Draw wick (high-low line)
              ctx.strokeStyle = wickColor;
              ctx.lineWidth = wickWidth;
              ctx.beginPath();
              ctx.moveTo(x, high);
              ctx.lineTo(x, low);
              ctx.stroke();

              // Draw body (open-close rectangle)
              const bodyTop = Math.min(open, close);
              const bodyHeight = Math.abs(close - open);

              if (bodyHeight > 1) {
                ctx.fillStyle = bodyColor;
                ctx.fillRect(
                  x - candleWidth / 2,
                  bodyTop,
                  candleWidth,
                  bodyHeight
                );

                // Add border to body
                ctx.strokeStyle = bodyColor;
                ctx.lineWidth = 1;
                ctx.strokeRect(
                  x - candleWidth / 2,
                  bodyTop,
                  candleWidth,
                  bodyHeight
                );
              } else {
                // Doji - draw a line
                ctx.strokeStyle = bodyColor;
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(x - candleWidth / 2, open);
                ctx.lineTo(x + candleWidth / 2, open);
                ctx.stroke();
              }
            });
          }
        });
      },
    });
  }

  async generatePriceChart(tokenData, timeframe = "1h") {
    try {
      console.log("Generating price chart for", tokenData, timeframe);
      let ohlcData, volumeData;

      // Try to fetch real OHLCV data first
      if (tokenData.pairAddress && tokenData.network) {
        try {
          // GeckoTerminal network mapping
          const networkMapping = {
            solana: "solana",
            ethereum: "eth",
            bsc: "bsc",
            polygon: "polygon_pos",
            arbitrum: "arbitrum",
            base: "base",
          };

          const mappedNetwork = networkMapping[tokenData.network.toLowerCase()];
          if (mappedNetwork) {
            console.log(
              `Attempting to fetch OHLCV data for ${mappedNetwork}/${tokenData.pairAddress}`
            );
            const realOhlcvData = await this.fetchOHLCVData(
              mappedNetwork,
              tokenData.pairAddress,
              timeframe
            );

            if (realOhlcvData && realOhlcvData.length > 0) {
              // Sort by timestamp (ascending order for proper chart display)
              ohlcData = realOhlcvData.sort(
                (a, b) => a.timestamp - b.timestamp
              );
              volumeData = ohlcData.map((candle) => candle.volume);
              console.log(
                `Using real OHLCV data with ${ohlcData.length} candles`
              );
            } else {
              throw new Error("No valid OHLCV data returned");
            }
          } else {
            throw new Error(
              `Network ${tokenData.network} not supported for OHLCV`
            );
          }
        } catch (ohlcvError) {
          console.warn(
            "Failed to fetch OHLCV data, falling back to generated data:",
            ohlcvError.message
          );
          //   ohlcData = this.generateOHLCData(tokenData.price);
          //   volumeData = this.generateVolumeData(ohlcData.length);
        }
      } else {
        console.log("Missing pairAddress or network, using generated data");
        // ohlcData = this.generateOHLCData(tokenData.price);
        // volumeData = this.generateVolumeData(ohlcData.length);
      }

      // Create time labels
      const labels = [];
      const now = Date.now();

      for (let i = 0; i < ohlcData.length; i++) {
        const candle = ohlcData[i];

        if (candle.timestamp) {
          // Real data with timestamps
          const candleTime = new Date(candle.timestamp * 1000); // Convert to milliseconds
          const timeDiffMs = now - candleTime.getTime();
          const timeDiffHours = Math.floor(timeDiffMs / (1000 * 60 * 60));
          const timeDiffDays = Math.floor(timeDiffHours / 24);

          if (timeDiffHours < 1) {
            const minutes = Math.floor(timeDiffMs / (1000 * 60));
            labels.push(`${minutes}m`);
          } else if (timeDiffHours < 24) {
            labels.push(`${timeDiffHours}h`);
          } else if (timeDiffDays < 7) {
            const remainingHours = timeDiffHours % 24;
            labels.push(
              remainingHours === 0
                ? `${timeDiffDays}d`
                : `${timeDiffDays}d ${remainingHours}h`
            );
          } else {
            labels.push(
              candleTime.toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
              })
            );
          }
        } else {
          // Generated data - use reverse index for "time ago" format
          const hoursAgo = ohlcData.length - 1 - i;
          if (hoursAgo === 0) {
            labels.push("Now");
          } else if (hoursAgo < 24) {
            labels.push(`${hoursAgo}h`);
          } else {
            const days = Math.floor(hoursAgo / 24);
            const hours = hoursAgo % 24;
            labels.push(hours === 0 ? `${days}d` : `${days}d ${hours}h`);
          }
        }
      }

      // Prepare data for the chart
      const candlestickPoints = ohlcData.map((candle, index) => ({
        x: index,
        y: candle.c, // Use close price for positioning
        o: candle.o,
        h: candle.h,
        l: candle.l,
        c: candle.c,
      }));

      const volumeBars = volumeData.map((volume, index) => ({
        x: index,
        y: volume,
      }));

      const configuration = {
        type: "line",
        data: {
          labels: labels,
          datasets: [
            {
              type: "scatter",
              label: `${tokenData.symbol} Price`,
              data: candlestickPoints,
              pointRadius: 0,
              showLine: false,
              yAxisID: "y",
              order: 1,
            },
            {
              type: "bar",
              label: "Volume",
              data: volumeBars,
              backgroundColor: function (context) {
                const index = context.dataIndex;
                if (index >= 1) {
                  const current = ohlcData[index];
                  const prev = ohlcData[index - 1];
                  return current.c >= prev.c
                    ? "rgba(16, 185, 129, 0.3)"
                    : "rgba(239, 68, 68, 0.3)";
                }
                return "rgba(107, 114, 128, 0.3)";
              },
              borderColor: function (context) {
                const index = context.dataIndex;
                if (index >= 1) {
                  const current = ohlcData[index];
                  const prev = ohlcData[index - 1];
                  return current.c >= prev.c
                    ? "rgba(16, 185, 129, 0.6)"
                    : "rgba(239, 68, 68, 0.6)";
                }
                return "rgba(107, 114, 128, 0.6)";
              },
              borderWidth: 1,
              yAxisID: "y1",
              order: 2,
              barThickness: 6,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          layout: {
            padding: {
              top: 20,
              right: 80,
              bottom: 10,
              left: 20,
            },
          },
          scales: {
            x: {
              grid: {
                display: true,
                color: "rgba(100, 116, 139, 0.1)",
                drawBorder: false,
              },
              ticks: {
                color: "#64748b",
                maxTicksLimit: 8,
                font: {
                  size: 10,
                },
              },
              border: {
                display: false,
              },
            },
            y: {
              type: "linear",
              position: "right",
              grid: {
                display: true,
                color: "rgba(100, 116, 139, 0.1)",
                drawBorder: false,
              },
              ticks: {
                color: "#cbd5e1",
                callback: function (value) {
                  return "$" + this.formatPrice(value);
                }.bind(this),
                font: {
                  size: 11,
                  weight: "500",
                },
                padding: 8,
              },
              border: {
                display: false,
              },
            },
            y1: {
              type: "linear",
              position: "right",
              max: function (context) {
                const maxVolume = Math.max(...volumeData);
                return maxVolume * 5; // Volume bars in bottom 20%
              },
              grid: {
                display: false,
              },
              ticks: {
                display: false,
              },
              border: {
                display: false,
              },
            },
          },
          plugins: {
            title: {
              display: true,
              text: `${tokenData.name} (${
                tokenData.symbol
              }) • $${this.formatPrice(tokenData.price)}`,
              color: "#f1f5f9",
              font: {
                size: 18,
                weight: "600",
              },
              padding: {
                top: 10,
                bottom: 20,
              },
            },
            legend: {
              display: false,
            },
            tooltip: {
              enabled: true,
              backgroundColor: "rgba(15, 23, 42, 0.95)",
              titleColor: "#f1f5f9",
              bodyColor: "#cbd5e1",
              borderColor: "#475569",
              borderWidth: 1,
              cornerRadius: 8,
              displayColors: false,
              filter: function (tooltipItem) {
                return tooltipItem.datasetIndex === 0; // Only show tooltip for candlestick data
              },
              callbacks: {
                title: function (context) {
                  const label = context[0].label;
                  return `${label} ago`;
                },
                label: function (context) {
                  const data = context.raw;
                  if (data.o !== undefined) {
                    return [
                      `Open: $${this.formatPrice(data.o)}`,
                      `High: $${this.formatPrice(data.h)}`,
                      `Low: $${this.formatPrice(data.l)}`,
                      `Close: $${this.formatPrice(data.c)}`,
                    ];
                  }
                  return "";
                }.bind(this),
              },
            },
          },
          interaction: {
            intersect: false,
            mode: "index",
          },
          elements: {
            point: {
              radius: 0,
            },
          },
        },
      };

      // Generate chart image buffer
      const imageBuffer = await this.chartJSNodeCanvas.renderToBuffer(
        configuration
      );
      return imageBuffer;
    } catch (error) {
      console.error("Chart generation failed:", error);
      throw new Error("Failed to generate chart");
    }
  }

  generateOHLCData(currentPrice, periods = 48) {
    const data = [];
    let price = currentPrice;
    const baseVolatility = 0.015; // 1.5% base volatility

    for (let i = 0; i < periods; i++) {
      // Generate realistic price movement for this period
      const volatility = baseVolatility * (0.8 + Math.random() * 0.4);
      const trendDirection = Math.sin(i * 0.1) * 0.3; // Add some trending
      const randomDirection = (Math.random() - 0.5) * 2;
      const direction = trendDirection + randomDirection * 0.7;

      // Open price (previous close or adjusted)
      const open = i === 0 ? price : data[i - 1].c;

      // Generate realistic intraday movement
      const maxMove = open * volatility;
      const highMove =
        Math.abs(direction) * maxMove + Math.random() * maxMove * 0.5;
      const lowMove =
        Math.abs(direction) * maxMove + Math.random() * maxMove * 0.5;

      const high = open + highMove;
      const low = open - lowMove;

      // Close price - influenced by direction but with some randomness
      const closeDirection = direction * 0.7 + (Math.random() - 0.5) * 0.6;
      const close = open + closeDirection * maxMove;

      // Ensure realistic OHLC relationships
      const candle = {
        o: Math.max(open, 0.000001),
        h: Math.max(high, open, Math.max(close, 0.000001)),
        l: Math.min(low, open, Math.max(close, 0.000001)),
        c: Math.max(close, 0.000001),
      };

      // Final validation
      candle.h = Math.max(candle.o, candle.h, candle.l, candle.c);
      candle.l = Math.min(candle.o, candle.h, candle.l, candle.c);

      data.push(candle);
      price = candle.c;
    }

    return data;
  }

  generateVolumeData(periods) {
    const baseVolume = 50000000; // 50M base volume
    const data = [];

    for (let i = 0; i < periods; i++) {
      // Generate realistic volume with some patterns
      const timePattern = Math.sin(i * 0.3) * 0.3 + 1; // Time-based variation
      const randomFactor = 0.5 + Math.random() * 1.5; // Random 0.5x to 2x
      const volume = Math.floor(baseVolume * timePattern * randomFactor);
      data.push(volume);
    }

    return data;
  }

  formatPrice(price) {
    if (!price) return "0.00";

    if (price < 0.000001) {
      return price.toExponential(2);
    } else if (price < 0.001) {
      return price.toFixed(8);
    } else if (price < 1) {
      return price.toFixed(6);
    } else if (price < 1000) {
      return price.toFixed(2);
    } else {
      return price.toLocaleString("en-US", {
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      });
    }
  }

  getSupportedTimeframes() {
    return ["1m", "5m", "15m", "1h", "4h", "1d"];
  }

  validateTimeframe(timeframe) {
    const supported = this.getSupportedTimeframes();
    return supported.includes(timeframe) ? timeframe : "1h";
  }

  mapToGeckoTimeframe(timeframe) {
    // Map to GeckoTerminal format
    const geckoMapping = {
      "1m": "minute",
      "5m": "minute", // Will use aggregate parameter
      "15m": "minute", // Will use aggregate parameter
      "1h": "hour",
      "4h": "hour", // Will use aggregate parameter
      "1d": "day",
    };

    return geckoMapping[timeframe] || "hour";
  }

  getAggregateValue(timeframe) {
    const aggregateMapping = {
      "5m": 5,
      "15m": 15,
      "4h": 4,
    };

    return aggregateMapping[timeframe] || null;
  }

  async fetchOHLCVData(network, poolAddress, timeframe = "1h") {
    try {
      // Validate and sanitize timeframe
      const validTimeframe = this.validateTimeframe(timeframe);
      const geckoTimeframe = this.mapToGeckoTimeframe(validTimeframe);
      const aggregateValue = this.getAggregateValue(validTimeframe);

      let url = `${this.ohlcvAPI}/networks/${network}/pools/${poolAddress}/ohlcv/${geckoTimeframe}`;

      // Add aggregate parameter if needed
      if (aggregateValue) {
        url += `?aggregate=${aggregateValue}&limit=50`;
      }

      console.log(`Fetching OHLCV data from: ${url}`);

      const response = await axios.get(url, {
        timeout: 10000,
        headers: {
          accept: "application/json",
          "User-Agent": "TelegramBot/1.0",
        },
      });

      // Validate GeckoTerminal response format
      if (
        !response.data ||
        !response.data.data ||
        !response.data.data.attributes ||
        !response.data.data.attributes.ohlcv_list
      ) {
        throw new Error("Invalid GeckoTerminal OHLCV response format");
      }

      const ohlcvList = response.data.data.attributes.ohlcv_list;
      if (!Array.isArray(ohlcvList)) {
        throw new Error("OHLCV list is not an array");
      }

      // Parse OHLCV data - GeckoTerminal format: [[timestamp, open, high, low, close, volume], ...]
      const ohlcvData = ohlcvList.map((item) => {
        if (!Array.isArray(item) || item.length < 6) {
          throw new Error("Invalid OHLCV item format");
        }

        return {
          timestamp: item[0],
          o: parseFloat(item[1]) || 0,
          h: parseFloat(item[2]) || 0,
          l: parseFloat(item[3]) || 0,
          c: parseFloat(item[4]) || 0,
          volume: parseFloat(item[5]) || 0,
        };
      });

      // Validate and clean data
      const validData = ohlcvData.filter(
        (item) =>
          item.o > 0 &&
          item.h > 0 &&
          item.l > 0 &&
          item.c > 0 &&
          item.h >= Math.max(item.o, item.c) &&
          item.l <= Math.min(item.o, item.c)
      );

      if (validData.length === 0) {
        throw new Error("No valid OHLCV data found");
      }

      console.log(`Successfully fetched ${validData.length} OHLCV data points`);
      return validData;
    } catch (error) {
      console.error("Failed to fetch OHLCV data:", error.message);
      throw error;
    }
  }

  async fetchHistoricalData(network, tokenAddress, currentPrice) {
    try {
      // For production, integrate with real APIs like:
      // - Birdeye API for Solana
      // - Moralis for multi-chain
      // - CoinGecko Pro
      return this.generateOHLCData(currentPrice);
    } catch (error) {
      console.error("Failed to fetch historical data:", error);
      return this.generateOHLCData(currentPrice);
    }
  }
}

module.exports = { ChartGenerator };
