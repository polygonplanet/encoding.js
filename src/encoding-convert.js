var config = require('./config');
var util = require('./util');
var EncodingDetect = require('./encoding-detect');
var EncodingTable = require('./encoding-table');
var sjisExt = require('./sjis-ext');

/**
 * JIS to SJIS
 */
function JISToSJIS(data) {
  EncodingTable.initConversionTables();

  var index = 0;
  var i = 0;
  var len = data && data.length;
  var b1, b2, jis;
  var results = createBuffer(8, len);
  var n = 0;

  for (; i < len; i++) {
    // escape sequence
    while (data[i] === 0x1B) {
      if ((data[i + 1] === 0x24 && data[i + 2] === 0x42) ||
          (data[i + 1] === 0x24 && data[i + 2] === 0x40)) {
        index = 1;
      } else if ((data[i + 1] === 0x28 && data[i + 2] === 0x49)) {
        index = 2;
      } else if (data[i + 1] === 0x24 && data[i + 2] === 0x28 &&
                 data[i + 3] === 0x44) {
        index = 3;
        i++;
      } else {
        index = 0;
      }

      i += 3;
      if (data[i] === void 0) {
        return util.truncateBuffer(results, n);
      }
    }

    if (index === 1 || index === 3) {
      b1 = data[i];
      b2 = data[++i];
      if (index === 3) {
        jis = remapJISX0212ToCP932(b1, b2);
        if (!jis) {
          // Shift_JIS cannot represent this JIS X 0212:1990 character.
          results[n++] = config.FALLBACK_CHARACTER;
          continue;
        }
        b1 = jis >> 8;
        b2 = jis & 0xFF;
      }

      if (b1 & 0x01) {
        b1 >>= 1;
        if (b1 < 0x2F) {
          b1 += 0x71;
        } else {
          b1 -= 0x4F;
        }
        if (b2 > 0x5F) {
          b2 += 0x20;
        } else {
          b2 += 0x1F;
        }
      } else {
        b1 >>= 1;
        if (b1 <= 0x2F) {
          b1 += 0x70;
        } else {
          b1 -= 0x50;
        }
        b2 += 0x7E;
      }
      results[n++] = b1 & 0xFF;
      results[n++] = b2 & 0xFF;
    } else if (index === 2) {
      results[n++] = data[i] + 0x80 & 0xFF;
    } else {
      results[n++] = data[i] & 0xFF;
    }
  }

  return util.truncateBuffer(results, n);
}
exports.JISToSJIS = JISToSJIS;

/**
 * JIS to EUCJP
 */
function JISToEUCJP(data) {
  var index = 0;
  var len = data && data.length;
  var i = 0;
  var results = createBuffer(8, len * 2);
  var n = 0;

  for (; i < len; i++) {
    // escape sequence
    while (data[i] === 0x1B) {
      if ((data[i + 1] === 0x24 && data[i + 2] === 0x42) ||
          (data[i + 1] === 0x24 && data[i + 2] === 0x40)) {
        index = 1;
      } else if ((data[i + 1] === 0x28 && data[i + 2] === 0x49)) {
        index = 2;
      } else if (data[i + 1] === 0x24 && data[i + 2] === 0x28 &&
                 data[i + 3] === 0x44) {
        index = 3;
        i++;
      } else {
        index = 0;
      }

      i += 3;
      if (data[i] === void 0) {
        return util.truncateBuffer(results, n);
      }
    }

    if (index === 1) {
      results[n++] = data[i] + 0x80 & 0xFF;
      results[n++] = data[++i] + 0x80 & 0xFF;
    } else if (index === 2) {
      results[n++] = 0x8E;
      results[n++] = data[i] + 0x80 & 0xFF;
    } else if (index === 3) {
      results[n++] = 0x8F;
      results[n++] = data[i] + 0x80 & 0xFF;
      results[n++] = data[++i] + 0x80 & 0xFF;
    } else {
      results[n++] = data[i] & 0xFF;
    }
  }

  return util.truncateBuffer(results, n);
}
exports.JISToEUCJP = JISToEUCJP;

/**
 * SJIS to JIS
 */
function SJISToJIS(data) {
  var index = 0;
  var len = data && data.length;
  var i = 0;
  var b1, b2, remapped;
  var results = createBuffer(8, len * 4 + 4);
  var n = 0;

  var esc = [
    0x1B, 0x28, 0x42,
    0x1B, 0x24, 0x42,
    0x1B, 0x28, 0x49
  ];

  for (; i < len; i++) {
    b1 = data[i];
    if (b1 >= 0xA1 && b1 <= 0xDF) {
      if (index !== 2) {
        index = 2;
        results[n++] = esc[6];
        results[n++] = esc[7];
        results[n++] = esc[8];
      }
      results[n++] = b1 - 0x80 & 0xFF;
    } else if (b1 >= 0x80) {
      b2 = data[++i];
      if (!(b2 >= 0x40 && b2 <= 0xFC) || b2 === 0x7F) {
        // Invalid trail byte. An ASCII byte below 0x40 is converted as the next character.
        if (b2 < 0x40) {
          i--;
        }
        if (index !== 0) {
          index = 0;
          results[n++] = esc[0];
          results[n++] = esc[1];
          results[n++] = esc[2];
        }
        results[n++] = config.FALLBACK_CHARACTER;
        continue;
      }
      if (index !== 1) {
        index = 1;
        results[n++] = esc[3];
        results[n++] = esc[4];
        results[n++] = esc[5];
      }

      if (sjisExt.hasCP932DuplicateCode(b1)) {
        // Remap CP932 duplicate codes and IBM extended characters
        remapped = sjisExt.remapCP932DuplicateCode(b1, b2);
        b1 = remapped >> 8;
        b2 = remapped & 0xFF;
      }

      b1 <<= 1;
      if (b2 < 0x9F) {
        if (b1 < 0x13F) {
          b1 -= 0xE1;
        } else {
          b1 -= 0x61;
        }
        if (b2 > 0x7E) {
          b2 -= 0x20;
        } else {
          b2 -= 0x1F;
        }
      } else {
        if (b1 < 0x13F) {
          b1 -= 0xE0;
        } else {
          b1 -= 0x60;
        }
        b2 -= 0x7E;
      }
      results[n++] = b1 & 0xFF;
      results[n++] = b2 & 0xFF;
    } else {
      if (index !== 0) {
        index = 0;
        results[n++] = esc[0];
        results[n++] = esc[1];
        results[n++] = esc[2];
      }
      results[n++] = b1 & 0xFF;
    }
  }

  if (index !== 0) {
    results[n++] = esc[0];
    results[n++] = esc[1];
    results[n++] = esc[2];
  }

  return util.truncateBuffer(results, n);
}
exports.SJISToJIS = SJISToJIS;

/**
 * SJIS to EUCJP
 */
function SJISToEUCJP(data) {
  var len = data && data.length;
  var i = 0;
  var b1, b2, remapped;
  var results = createBuffer(8, len * 2);
  var n = 0;

  for (; i < len; i++) {
    b1 = data[i];
    if (b1 >= 0xA1 && b1 <= 0xDF) {
      results[n++] = 0x8E;
      results[n++] = b1;
    } else if (b1 >= 0x81) {
      b2 = data[++i];
      if (!(b2 >= 0x40 && b2 <= 0xFC) || b2 === 0x7F) {
        // Invalid trail byte. An ASCII byte below 0x40 is converted as the next character.
        if (b2 < 0x40) {
          i--;
        }
        results[n++] = config.FALLBACK_CHARACTER;
        continue;
      }
      if (sjisExt.hasCP932DuplicateCode(b1)) {
        // Remap CP932 duplicate codes and IBM extended characters
        remapped = sjisExt.remapCP932DuplicateCode(b1, b2);
        b1 = remapped >> 8;
        b2 = remapped & 0xFF;
      }

      b1 <<= 1;
      if (b2 < 0x9F) {
        if (b1 < 0x13F) {
          b1 -= 0x61;
        } else {
          b1 -= 0xE1;
        }

        if (b2 > 0x7E) {
          b2 += 0x60;
        } else {
          b2 += 0x61;
        }
      } else {
        if (b1 < 0x13F) {
          b1 -= 0x60;
        } else {
          b1 -= 0xE0;
        }
        b2 += 0x02;
      }
      results[n++] = b1 & 0xFF;
      results[n++] = b2 & 0xFF;
    } else {
      results[n++] = b1 & 0xFF;
    }
  }

  return util.truncateBuffer(results, n);
}
exports.SJISToEUCJP = SJISToEUCJP;

/**
 * EUCJP to JIS
 */
function EUCJPToJIS(data) {
  var index = 0;
  var len = data && data.length;
  var i = 0;
  var b, b2;
  var results = createBuffer(8, len * 4 + 5);
  var n = 0;

  // escape sequence
  var esc = [
    0x1B, 0x28, 0x42,
    0x1B, 0x24, 0x42,
    0x1B, 0x28, 0x49,
    0x1B, 0x24, 0x28, 0x44
  ];

  for (; i < len; i++) {
    b = data[i];
    if (b === 0x8E) {
      b2 = data[++i];
      if (!(b2 >= 0xA1 && b2 <= 0xDF)) {
        // Invalid trail byte. An ASCII byte is converted as the next character.
        if (b2 < 0x80) {
          i--;
        }
        if (index !== 0) {
          index = 0;
          results[n++] = esc[0];
          results[n++] = esc[1];
          results[n++] = esc[2];
        }
        results[n++] = config.FALLBACK_CHARACTER;
        continue;
      }
      if (index !== 2) {
        index = 2;
        results[n++] = esc[6];
        results[n++] = esc[7];
        results[n++] = esc[8];
      }
      results[n++] = b2 - 0x80 & 0xFF;
    } else if (b === 0x8F) {
      if (index !== 3) {
        index = 3;
        results[n++] = esc[9];
        results[n++] = esc[10];
        results[n++] = esc[11];
        results[n++] = esc[12];
      }
      results[n++] = data[++i] - 0x80 & 0xFF;
      results[n++] = data[++i] - 0x80 & 0xFF;
    } else if (b > 0x8E) {
      if (index !== 1) {
        index = 1;
        results[n++] = esc[3];
        results[n++] = esc[4];
        results[n++] = esc[5];
      }
      results[n++] = b - 0x80 & 0xFF;
      results[n++] = data[++i] - 0x80 & 0xFF;
    } else {
      if (index !== 0) {
        index = 0;
        results[n++] = esc[0];
        results[n++] = esc[1];
        results[n++] = esc[2];
      }
      results[n++] = b & 0xFF;
    }
  }

  if (index !== 0) {
    results[n++] = esc[0];
    results[n++] = esc[1];
    results[n++] = esc[2];
  }

  return util.truncateBuffer(results, n);
}
exports.EUCJPToJIS = EUCJPToJIS;

/**
 * EUCJP to SJIS
 */
function EUCJPToSJIS(data) {
  EncodingTable.initConversionTables();

  var len = data && data.length;
  var i = 0;
  var b1, b2, jis;
  var results = createBuffer(8, len + 1);
  var n = 0;

  for (; i < len; i++) {
    b1 = data[i];
    if (b1 === 0x8F) {
      jis = remapJISX0212ToCP932(data[++i] - 0x80, data[++i] - 0x80);
      if (!jis) {
        // Shift_JIS cannot represent this JIS X 0212:1990 character.
        results[n++] = config.FALLBACK_CHARACTER;
        continue;
      }
      // Convert the EUC-JP form of the code as the following 2-byte characters
      b1 = (jis >> 8) + 0x80;
      b2 = (jis & 0xFF) + 0x80;
    } else if (b1 > 0x8E) {
      b2 = data[++i];
    }

    if (b1 > 0x8E) {
      if (b1 & 0x01) {
        b1 >>= 1;
        if (b1 < 0x6F) {
          b1 += 0x31;
        } else {
          b1 += 0x71;
        }

        if (b2 > 0xDF) {
          b2 -= 0x60;
        } else {
          b2 -= 0x61;
        }
      } else {
        b1 >>= 1;
        if (b1 <= 0x6F) {
          b1 += 0x30;
        } else {
          b1 += 0x70;
        }
        b2 -= 0x02;
      }
      results[n++] = b1 & 0xFF;
      results[n++] = b2 & 0xFF;
    } else if (b1 === 0x8E) {
      b2 = data[++i];
      if (!(b2 >= 0xA1 && b2 <= 0xDF)) {
        // Invalid trail byte. An ASCII byte is converted as the next character.
        if (b2 < 0x80) {
          i--;
        }
        results[n++] = config.FALLBACK_CHARACTER;
        continue;
      }
      results[n++] = b2;
    } else {
      results[n++] = b1 & 0xFF;
    }
  }

  return util.truncateBuffer(results, n);
}
exports.EUCJPToSJIS = EUCJPToSJIS;

/**
 * SJIS To UTF-8
 */
function SJISToUTF8(data) {
  EncodingTable.initConversionTables();

  var i = 0;
  var len = data && data.length;
  var b, b1, b2, u2, u3, jis, utf8, remapped;
  var results = createBuffer(8, len * 3);
  var n = 0;

  for (; i < len; i++) {
    b = data[i];
    if (b >= 0xA1 && b <= 0xDF) {
      b2 = b - 0x40;
      u2 = 0xBC | ((b2 >> 6) & 0x03);
      u3 = 0x80 | (b2 & 0x3F);

      results[n++] = 0xEF;
      results[n++] = u2 & 0xFF;
      results[n++] = u3 & 0xFF;
    } else if (b >= 0x80) {
      b2 = data[++i];
      if (!(b2 >= 0x40 && b2 <= 0xFC) || b2 === 0x7F) {
        // Invalid trail byte. An ASCII byte below 0x40 is converted as the next character.
        if (b2 < 0x40) {
          i--;
        }
        results[n++] = config.FALLBACK_CHARACTER;
        continue;
      }
      if (sjisExt.hasCP932DuplicateCode(b)) {
        // Remap CP932 duplicate codes and IBM extended characters
        remapped = sjisExt.remapCP932DuplicateCode(b, b2);
        b = remapped >> 8;
        b2 = remapped & 0xFF;
      }

      b1 = b << 1;
      if (b2 < 0x9F) {
        if (b1 < 0x13F) {
          b1 -= 0xE1;
        } else {
          b1 -= 0x61;
        }

        if (b2 > 0x7E) {
          b2 -= 0x20;
        } else {
          b2 -= 0x1F;
        }
      } else {
        if (b1 < 0x13F) {
          b1 -= 0xE0;
        } else {
          b1 -= 0x60;
        }
        b2 -= 0x7E;
      }

      b1 &= 0xFF;
      jis = (b1 << 8) + b2;

      utf8 = EncodingTable.JIS_TO_UTF8_TABLE[jis];
      if (!utf8) {
        results[n++] = config.FALLBACK_CHARACTER;
      } else {
        if (utf8 < 0xFFFF) {
          results[n++] = utf8 >> 8 & 0xFF;
          results[n++] = utf8 & 0xFF;
        } else {
          results[n++] = utf8 >> 16 & 0xFF;
          results[n++] = utf8 >> 8 & 0xFF;
          results[n++] = utf8 & 0xFF;
        }
      }
    } else {
      results[n++] = data[i] & 0xFF;
    }
  }

  return util.truncateBuffer(results, n);
}
exports.SJISToUTF8 = SJISToUTF8;

/**
 * EUC-JP to UTF-8
 */
function EUCJPToUTF8(data) {
  EncodingTable.initConversionTables();

  var i = 0;
  var len = data && data.length;
  var b, b2, u2, u3, j2, j3, jis, utf8;
  var results = createBuffer(8, len * 3);
  var n = 0;

  for (; i < len; i++) {
    b = data[i];
    if (b === 0x8E) {
      b2 = data[++i];
      if (!(b2 >= 0xA1 && b2 <= 0xDF)) {
        // Invalid trail byte. An ASCII byte is converted as the next character.
        if (b2 < 0x80) {
          i--;
        }
        results[n++] = config.FALLBACK_CHARACTER;
        continue;
      }
      b2 -= 0x40;
      u2 = 0xBC | ((b2 >> 6) & 0x03);
      u3 = 0x80 | (b2 & 0x3F);

      results[n++] = 0xEF;
      results[n++] = u2 & 0xFF;
      results[n++] = u3 & 0xFF;
    } else if (b === 0x8F) {
      j2 = data[++i] - 0x80;
      j3 = data[++i] - 0x80;
      jis = (j2 << 8) + j3;

      utf8 = EncodingTable.JISX0212_TO_UTF8_TABLE[jis];
      if (!utf8) {
        results[n++] = config.FALLBACK_CHARACTER;
      } else {
        if (utf8 < 0x80) {
          results[n++] = utf8;
        } else if (utf8 < 0xFFFF) {
          results[n++] = utf8 >> 8 & 0xFF;
          results[n++] = utf8 & 0xFF;
        } else {
          results[n++] = utf8 >> 16 & 0xFF;
          results[n++] = utf8 >>  8 & 0xFF;
          results[n++] = utf8 & 0xFF;
        }
      }
    } else if (b >= 0x80) {
      jis = ((b - 0x80) << 8) + (data[++i] - 0x80);

      utf8 = EncodingTable.JIS_TO_UTF8_TABLE[jis];
      if (!utf8) {
        results[n++] = config.FALLBACK_CHARACTER;
      } else {
        if (utf8 < 0xFFFF) {
          results[n++] = utf8 >> 8 & 0xFF;
          results[n++] = utf8 & 0xFF;
        } else {
          results[n++] = utf8 >> 16 & 0xFF;
          results[n++] = utf8 >>  8 & 0xFF;
          results[n++] = utf8 & 0xFF;
        }
      }
    } else {
      results[n++] = data[i] & 0xFF;
    }
  }

  return util.truncateBuffer(results, n);
}
exports.EUCJPToUTF8 = EUCJPToUTF8;

/**
 * JIS to UTF-8
 */
function JISToUTF8(data) {
  EncodingTable.initConversionTables();

  var index = 0;
  var i = 0;
  var len = data && data.length;
  var b2, u2, u3, jis, utf8;
  var results = createBuffer(8, len * 3);
  var n = 0;

  for (; i < len; i++) {
    while (data[i] === 0x1B) {
      if ((data[i + 1] === 0x24 && data[i + 2] === 0x42) ||
          (data[i + 1] === 0x24 && data[i + 2] === 0x40)) {
        index = 1;
      } else if (data[i + 1] === 0x28 && data[i + 2] === 0x49) {
        index = 2;
      } else if (data[i + 1] === 0x24 && data[i + 2] === 0x28 &&
                 data[i + 3] === 0x44) {
        index = 3;
        i++;
      } else {
        index = 0;
      }

      i += 3;
      if (data[i] === void 0) {
        return util.truncateBuffer(results, n);
      }
    }

    if (index === 1) {
      jis = (data[i] << 8) + data[++i];

      utf8 = EncodingTable.JIS_TO_UTF8_TABLE[jis];
      if (!utf8) {
        results[n++] = config.FALLBACK_CHARACTER;
      } else {
        if (utf8 < 0xFFFF) {
          results[n++] = utf8 >> 8 & 0xFF;
          results[n++] = utf8 & 0xFF;
        } else {
          results[n++] = utf8 >> 16 & 0xFF;
          results[n++] = utf8 >>  8 & 0xFF;
          results[n++] = utf8 & 0xFF;
        }
      }
    } else if (index === 2) {
      b2 = data[i] + 0x40;
      u2 = 0xBC | ((b2 >> 6) & 0x03);
      u3 = 0x80 | (b2 & 0x3F);

      results[n++] = 0xEF;
      results[n++] = u2 & 0xFF;
      results[n++] = u3 & 0xFF;
    } else if (index === 3) {
      jis = (data[i] << 8) + data[++i];

      utf8 = EncodingTable.JISX0212_TO_UTF8_TABLE[jis];
      if (!utf8) {
        results[n++] = config.FALLBACK_CHARACTER;
      } else {
        if (utf8 < 0x80) {
          results[n++] = utf8;
        } else if (utf8 < 0xFFFF) {
          results[n++] = utf8 >> 8 & 0xFF;
          results[n++] = utf8 & 0xFF;
        } else {
          results[n++] = utf8 >> 16 & 0xFF;
          results[n++] = utf8 >>  8 & 0xFF;
          results[n++] = utf8 & 0xFF;
        }
      }
    } else {
      results[n++] = data[i] & 0xFF;
    }
  }

  return util.truncateBuffer(results, n);
}
exports.JISToUTF8 = JISToUTF8;

/**
 * UTF-8 to SJIS
 */
function UTF8ToSJIS(data, options) {
  EncodingTable.initConversionTables();

  var i = 0;
  var len = data && data.length;
  var b, b1, b2, bytes, utf8, jis;
  var fallbackOption = options && options.fallback;
  var results = createBuffer(8, len, fallbackOption);
  var n = 0;

  for (; i < len; i++) {
    b = data[i];

    if (b >= 0x80) {
      if (b <= 0xDF) {
        // 2 bytes
        bytes = [b, data[i + 1]];
        utf8 = (b << 8) + data[++i];
      } else if (b <= 0xEF) {
        // 3 bytes
        bytes = [b, data[i + 1], data[i + 2]];
        utf8 = (b << 16) +
               (data[++i] << 8) +
               (data[++i] & 0xFF);
      } else {
        // 4 bytes
        bytes = [b, data[i + 1], data[i + 2], data[i + 3]];
        utf8 = (b << 24) +
               (data[++i] << 16) +
               (data[++i] << 8) +
               (data[++i] & 0xFF);
      }

      jis = EncodingTable.UTF8_TO_JIS_TABLE[utf8] ||
        EncodingTable.UTF8_TO_JIS_ALIAS_TABLE[utf8];
      if (jis == null) {
        if (fallbackOption) {
          n = handleFallback(results, n, bytes, fallbackOption);
        } else {
          results[n++] = config.FALLBACK_CHARACTER;
        }
      } else {
        if (jis < 0xFF) {
          results[n++] = jis + 0x80;
        } else {
          b1 = jis >> 8;
          b2 = jis & 0xFF;
          if (b1 & 0x01) {
            b1 >>= 1;
            if (b1 < 0x2F) {
              b1 += 0x71;
            } else {
              b1 -= 0x4F;
            }

            if (b2 > 0x5F) {
              b2 += 0x20;
            } else {
              b2 += 0x1F;
            }
          } else {
            b1 >>= 1;
            if (b1 <= 0x2F) {
              b1 += 0x70;
            } else {
              b1 -= 0x50;
            }
            b2 += 0x7E;
          }
          results[n++] = b1 & 0xFF;
          results[n++] = b2 & 0xFF;
        }
      }
    } else {
      results[n++] = data[i] & 0xFF;
    }
  }

  return util.truncateBuffer(results, n);
}
exports.UTF8ToSJIS = UTF8ToSJIS;

/**
 * UTF-8 to EUC-JP
 */
function UTF8ToEUCJP(data, options) {
  EncodingTable.initConversionTables();

  var i = 0;
  var len = data && data.length;
  var b, bytes, utf8, jis, isJISX0212;
  var fallbackOption = options && options.fallback;
  var results = createBuffer(8, len * 2, fallbackOption);
  var n = 0;

  for (; i < len; i++) {
    b = data[i];
    if (b >= 0x80) {
      if (b <= 0xDF) {
        // 2 bytes
        bytes = [b, data[i + 1]];
        utf8 = (b << 8) + data[++i];
      } else if (b <= 0xEF) {
        // 3 bytes
        bytes = [b, data[i + 1], data[i + 2]];
        utf8 = (b << 16) +
               (data[++i] << 8) +
               (data[++i] & 0xFF);
      } else {
        // 4 bytes
        bytes = [b, data[i + 1], data[i + 2], data[i + 3]];
        utf8 = (b << 24) +
               (data[++i] << 16) +
               (data[++i] << 8) +
               (data[++i] & 0xFF);
      }

      // JIS X 0212 chars duplicated into JIS X 0208 unassigned rows: use the JIS X 0212 form.
      jis = EncodingTable.UTF8_TO_JISX0212_TABLE[utf8];
      isJISX0212 = jis != null;

      if (jis == null) {
        jis = EncodingTable.UTF8_TO_JIS_TABLE[utf8] ||
          EncodingTable.UTF8_TO_JIS_ALIAS_TABLE[utf8];
      }
      if (jis == null) {
        if (fallbackOption) {
          n = handleFallback(results, n, bytes, fallbackOption);
        } else {
          results[n++] = config.FALLBACK_CHARACTER;
        }
      } else {
        if (jis < 0xFF) {
          results[n++] = 0x8E;
          results[n++] = jis - 0x80 & 0xFF;
        } else {
          if (isJISX0212) {
            results[n++] = 0x8F;
          }
          results[n++] = (jis >> 8) - 0x80 & 0xFF;
          results[n++] = (jis & 0xFF) - 0x80 & 0xFF;
        }
      }
    } else {
      results[n++] = data[i] & 0xFF;
    }
  }

  return util.truncateBuffer(results, n);
}
exports.UTF8ToEUCJP = UTF8ToEUCJP;

/**
 * UTF-8 to JIS
 */
function UTF8ToJIS(data, options) {
  EncodingTable.initConversionTables();

  var index = 0;
  var len = data && data.length;
  var i = 0;
  var b, bytes, utf8, jis, isJISX0212;
  var fallbackOption = options && options.fallback;
  var results = createBuffer(8, len * 4 + 3, fallbackOption);
  var n = 0;

  var esc = [
    0x1B, 0x28, 0x42,
    0x1B, 0x24, 0x42,
    0x1B, 0x28, 0x49,
    0x1B, 0x24, 0x28, 0x44
  ];

  for (; i < len; i++) {
    b = data[i];
    if (b < 0x80) {
      if (index !== 0) {
        index = 0;
        results[n++] = esc[0];
        results[n++] = esc[1];
        results[n++] = esc[2];
      }
      results[n++] = b & 0xFF;
    } else {
      if (b <= 0xDF) {
        // 2 bytes
        bytes = [b, data[i + 1]];
        utf8 = (b << 8) + data[++i];
      } else if (b <= 0xEF) {
        // 3 bytes
        bytes = [b, data[i + 1], data[i + 2]];
        utf8 = (b << 16) +
               (data[++i] << 8) +
               (data[++i] & 0xFF);
      } else {
        // 4 bytes
        bytes = [b, data[i + 1], data[i + 2], data[i + 3]];
        utf8 = (b << 24) +
               (data[++i] << 16) +
               (data[++i] << 8) +
               (data[++i] & 0xFF);
      }

      // JIS X 0212 chars duplicated into JIS X 0208 unassigned rows: use the JIS X 0212 form.
      jis = EncodingTable.UTF8_TO_JISX0212_TABLE[utf8];
      isJISX0212 = jis != null;

      if (jis == null) {
        jis = EncodingTable.UTF8_TO_JIS_TABLE[utf8] ||
          EncodingTable.UTF8_TO_JIS_ALIAS_TABLE[utf8];
      }

      if (jis == null) {
        if (index !== 0) {
          index = 0;
          results[n++] = esc[0];
          results[n++] = esc[1];
          results[n++] = esc[2];
        }

        if (fallbackOption) {
          n = handleFallback(results, n, bytes, fallbackOption);
        } else {
          results[n++] = config.FALLBACK_CHARACTER;
        }
      } else {
        if (jis < 0xFF) {
          // Halfwidth Katakana
          if (index !== 2) {
            index = 2;
            results[n++] = esc[6];
            results[n++] = esc[7];
            results[n++] = esc[8];
          }
          results[n++] = jis & 0xFF;
        } else {
          if (isJISX0212) {
            // JIS X 0212:1990
            if (index !== 3) {
              index = 3;
              results[n++] = esc[9];
              results[n++] = esc[10];
              results[n++] = esc[11];
              results[n++] = esc[12];
            }
          } else if (index !== 1) {
            // JIS X 0208
            index = 1;
            results[n++] = esc[3];
            results[n++] = esc[4];
            results[n++] = esc[5];
          }
          results[n++] = jis >> 8 & 0xFF;
          results[n++] = jis & 0xFF;
        }
      }
    }
  }

  if (index !== 0) {
    results[n++] = esc[0];
    results[n++] = esc[1];
    results[n++] = esc[2];
  }

  return util.truncateBuffer(results, n);
}
exports.UTF8ToJIS = UTF8ToJIS;

/**
 * UTF-16 (JavaScript Unicode array) to UTF-8
 */
function UNICODEToUTF8(data) {
  var i = 0;
  var len = data && data.length;
  var c, second;
  var results = createBuffer(8, len * 4);
  var n = 0;

  for (; i < len; i++) {
    c = data[i];

    // high surrogate
    if (c >= 0xD800 && c <= 0xDBFF && i + 1 < len) {
      second = data[i + 1];
      // low surrogate
      if (second >= 0xDC00 && second <= 0xDFFF) {
        c = (c - 0xD800) * 0x400 + second - 0xDC00 + 0x10000;
        i++;
      }
    }

    if (c < 0x80) {
      results[n++] = c;
    } else if (c < 0x800) {
      results[n++] = 0xC0 | (c >> 6);
      results[n++] = 0x80 | (c & 0x3F);
    } else if (c < 0x10000) {
      results[n++] = 0xE0 | (c >> 12);
      results[n++] = 0x80 | ((c >> 6) & 0x3F);
      results[n++] = 0x80 | (c & 0x3F);
    } else if (c < 0x110000) {
      results[n++] = 0xF0 | (c >> 18);
      results[n++] = 0x80 | ((c >> 12) & 0x3F);
      results[n++] = 0x80 | ((c >> 6) & 0x3F);
      results[n++] = 0x80 | (c & 0x3F);
    } else {
      results[n++] = config.FALLBACK_CHARACTER;
    }
  }

  return util.truncateBuffer(results, n);
}
exports.UNICODEToUTF8 = UNICODEToUTF8;

/**
 * UTF-8 to UTF-16 (JavaScript Unicode array)
 */
function UTF8ToUNICODE(data, options) {
  var i = 0;
  var len = data && data.length;
  var nibble, c, c2, c3, c4, code;
  // For internal use only
  // Returns raw Unicode code points without splitting into surrogate pairs
  var asCodePoint = options && options.asCodePoint;
  var results = asCodePoint ? [] : createBuffer(16, len * 2);
  var n = 0;

  while (i < len) {
    c = data[i++];
    nibble = c >> 4;
    if (nibble >= 0 && nibble <= 7) {
      // 0xxx xxxx
      code = c;
    } else if (nibble === 12 || nibble === 13) {
      // 110x xxxx
      // 10xx xxxx
      c2 = data[i++];
      code = ((c & 0x1F) << 6) | (c2 & 0x3F);
    } else if (nibble === 14) {
      // 1110 xxxx
      // 10xx xxxx
      // 10xx xxxx
      c2 = data[i++];
      c3 = data[i++];
      code = ((c & 0x0F) << 12) |
             ((c2 & 0x3F) << 6) |
              (c3 & 0x3F);
    } else if (nibble === 15) {
      // 1111 0xxx
      // 10xx xxxx
      // 10xx xxxx
      // 10xx xxxx
      c2 = data[i++];
      c3 = data[i++];
      c4 = data[i++];
      code = ((c & 0x7) << 18)   |
             ((c2 & 0x3F) << 12) |
             ((c3 & 0x3F) << 6)  |
              (c4 & 0x3F);
    } else {
      // 10xx xxxx: Ignore a continuation byte without a lead byte
      continue;
    }

    if (code <= 0xFFFF || asCodePoint) {
      results[n++] = code;
    } else {
      // Split in surrogate halves
      code -= 0x10000;
      results[n++] = (code >> 10) + 0xD800; // High surrogate
      results[n++] = (code % 0x400) + 0xDC00; // Low surrogate
    }
  }

  return util.truncateBuffer(results, n);
}
exports.UTF8ToUNICODE = UTF8ToUNICODE;

/**
 * UTF-16 (JavaScript Unicode array) to UTF-16
 *
 * UTF-16BE (big-endian)
 * Note: this function does not prepend the BOM by default.
 *
 * RFC 2781 4.3 Interpreting text labelled as UTF-16
 *   If the first two octets of the text is not 0xFE followed by
 *   0xFF, and is not 0xFF followed by 0xFE, then the text SHOULD be
 *   interpreted as being big-endian.
 *
 * @link https://www.ietf.org/rfc/rfc2781.txt
 * UTF-16, an encoding of ISO 10646
 */
function UNICODEToUTF16(data, options) {
  var results;

  if (options && options.bom) {
    var optBom = options.bom;
    if (!util.isString(optBom)) {
      optBom = 'BE';
    }

    var bom, utf16;
    if (optBom.charAt(0).toUpperCase() === 'B') {
      // Big-endian
      bom = [0xFE, 0xFF];
      utf16 = UNICODEToUTF16BE(data);
    } else {
      // Little-endian
      bom = [0xFF, 0xFE];
      utf16 = UNICODEToUTF16LE(data);
    }

    var len = utf16.length;
    var n = 0;
    results = createBuffer(8, len + 2);
    results[n++] = bom[0];
    results[n++] = bom[1];

    for (var i = 0; i < len; i++) {
      results[n++] = utf16[i];
    }
  } else {
    // Should be interpreted as being big-endian when text has no BOM
    results = UNICODEToUTF16BE(data);
  }

  return results;
}
exports.UNICODEToUTF16 = UNICODEToUTF16;

/**
 * UTF-16 (JavaScript Unicode array) to UTF-16BE
 *
 * @link https://www.ietf.org/rfc/rfc2781.txt
 * UTF-16, an encoding of ISO 10646
 */
function UNICODEToUTF16BE(data) {
  var i = 0;
  var len = data && data.length;
  var c;
  var results = createBuffer(8, len * 2);
  var n = 0;

  while (i < len) {
    c = data[i++];
    if (c <= 0xFF) {
      results[n++] = 0;
      results[n++] = c;
    } else if (c <= 0xFFFF) {
      results[n++] = c >> 8 & 0xFF;
      results[n++] = c & 0xFF;
    }
  }

  return util.truncateBuffer(results, n);
}
exports.UNICODEToUTF16BE = UNICODEToUTF16BE;

/**
 * UTF-16 (JavaScript Unicode array) to UTF-16LE
 *
 * @link https://www.ietf.org/rfc/rfc2781.txt
 * UTF-16, an encoding of ISO 10646
 */
function UNICODEToUTF16LE(data) {
  var i = 0;
  var len = data && data.length;
  var c;
  var results = createBuffer(8, len * 2);
  var n = 0;

  while (i < len) {
    c = data[i++];
    if (c <= 0xFF) {
      results[n++] = c;
      results[n++] = 0;
    } else if (c <= 0xFFFF) {
      results[n++] = c & 0xFF;
      results[n++] = c >> 8 & 0xFF;
    }
  }

  return util.truncateBuffer(results, n);
}
exports.UNICODEToUTF16LE = UNICODEToUTF16LE;

/**
 * UTF-16BE to UTF-16 (JavaScript Unicode array)
 *
 * @link https://www.ietf.org/rfc/rfc2781.txt
 * UTF-16, an encoding of ISO 10646
 */
function UTF16BEToUNICODE(data) {
  var i = 0;
  var len = data && data.length;
  var c1, c2;
  var results = createBuffer(16, len);
  var n = 0;

  if (len >= 2 &&
      ((data[0] === 0xFE && data[1] === 0xFF) ||
       (data[0] === 0xFF && data[1] === 0xFE))
  ) {
    i = 2;
  }

  while (i < len) {
    c1 = data[i++];
    c2 = data[i++];
    if (c1 === 0) {
      results[n++] = c2;
    } else {
      results[n++] = ((c1 & 0xFF) << 8) | (c2 & 0xFF);
    }
  }

  return util.truncateBuffer(results, n);
}
exports.UTF16BEToUNICODE = UTF16BEToUNICODE;

/**
 * UTF-16LE to UTF-16 (JavaScript Unicode array)
 *
 * @link https://www.ietf.org/rfc/rfc2781.txt
 * UTF-16, an encoding of ISO 10646
 */
function UTF16LEToUNICODE(data) {
  var i = 0;
  var len = data && data.length;
  var c1, c2;
  var results = createBuffer(16, len);
  var n = 0;

  if (len >= 2 &&
      ((data[0] === 0xFE && data[1] === 0xFF) ||
       (data[0] === 0xFF && data[1] === 0xFE))
  ) {
    i = 2;
  }

  while (i < len) {
    c1 = data[i++];
    c2 = data[i++];
    if (c2 === 0) {
      results[n++] = c1;
    } else {
      results[n++] = ((c2 & 0xFF) << 8) | (c1 & 0xFF);
    }
  }

  return util.truncateBuffer(results, n);
}
exports.UTF16LEToUNICODE = UTF16LEToUNICODE;

/**
 * UTF-16 to UTF-16 (JavaScript Unicode array)
 *
 * @link https://www.ietf.org/rfc/rfc2781.txt
 * UTF-16, an encoding of ISO 10646
 */
function UTF16ToUNICODE(data) {
  var i = 0;
  var len = data && data.length;
  var isLE = false;
  var first = true;
  var c1, c2;
  var results = createBuffer(16, len);
  var n = 0;

  while (i < len) {
    c1 = data[i++];
    c2 = data[i++];

    if (first && i === 2) {
      first = false;
      if (c1 === 0xFE && c2 === 0xFF) {
        isLE = false;
      } else if (c1 === 0xFF && c2 === 0xFE) {
        // Little-endian
        isLE = true;
      } else {
        isLE = EncodingDetect.isUTF16LE(data);
        i = 0;
      }
      continue;
    }

    if (isLE) {
      if (c2 === 0) {
        results[n++] = c1;
      } else {
        results[n++] = ((c2 & 0xFF) << 8) | (c1 & 0xFF);
      }
    } else {
      if (c1 === 0) {
        results[n++] = c2;
      } else {
        results[n++] = ((c1 & 0xFF) << 8) | (c2 & 0xFF);
      }
    }
  }

  return util.truncateBuffer(results, n);
}
exports.UTF16ToUNICODE = UTF16ToUNICODE;

/**
 * UTF-16 to UTF-16BE
 */
function UTF16ToUTF16BE(data) {
  var i = 0;
  var len = data && data.length;
  var isLE = false;
  var first = true;
  var c1, c2;
  var results = createBuffer(8, len);
  var n = 0;

  while (i < len) {
    c1 = data[i++];
    c2 = data[i++];

    if (first && i === 2) {
      first = false;
      if (c1 === 0xFE && c2 === 0xFF) {
        isLE = false;
      } else if (c1 === 0xFF && c2 === 0xFE) {
        // Little-endian
        isLE = true;
      } else {
        isLE = EncodingDetect.isUTF16LE(data);
        i = 0;
      }
      continue;
    }

    if (isLE) {
      results[n++] = c2;
      results[n++] = c1;
    } else {
      results[n++] = c1;
      results[n++] = c2;
    }
  }

  return util.truncateBuffer(results, n);
}
exports.UTF16ToUTF16BE = UTF16ToUTF16BE;

/**
 * UTF-16BE to UTF-16
 */
function UTF16BEToUTF16(data, options) {
  var isLE = false;
  var bom;

  if (options && options.bom) {
    var optBom = options.bom;
    if (!util.isString(optBom)) {
      optBom = 'BE';
    }

    if (optBom.charAt(0).toUpperCase() === 'B') {
      // Big-endian
      bom = [0xFE, 0xFF];
    } else {
      // Little-endian
      bom = [0xFF, 0xFE];
      isLE = true;
    }
  }

  var len = data && data.length;
  var i = 0;
  var results = createBuffer(8, len + 2);
  var n = 0;

  if (len >= 2 &&
      ((data[0] === 0xFE && data[1] === 0xFF) ||
       (data[0] === 0xFF && data[1] === 0xFE))
  ) {
    i = 2;
  }

  if (bom) {
    results[n++] = bom[0];
    results[n++] = bom[1];
  }

  var c1, c2;
  while (i < len) {
    c1 = data[i++];
    c2 = data[i++];

    if (isLE) {
      results[n++] = c2;
      results[n++] = c1;
    } else {
      results[n++] = c1;
      results[n++] = c2;
    }
  }

  return util.truncateBuffer(results, n);
}
exports.UTF16BEToUTF16 = UTF16BEToUTF16;

/**
 * UTF-16 to UTF-16LE
 */
function UTF16ToUTF16LE(data) {
  var i = 0;
  var len = data && data.length;
  var isLE = false;
  var first = true;
  var c1, c2;

  var results = createBuffer(8, len);
  var n = 0;

  while (i < len) {
    c1 = data[i++];
    c2 = data[i++];

    if (first && i === 2) {
      first = false;
      if (c1 === 0xFE && c2 === 0xFF) {
        isLE = false;
      } else if (c1 === 0xFF && c2 === 0xFE) {
        // Little-endian
        isLE = true;
      } else {
        isLE = EncodingDetect.isUTF16LE(data);
        i = 0;
      }
      continue;
    }

    if (isLE) {
      results[n++] = c1;
      results[n++] = c2;
    } else {
      results[n++] = c2;
      results[n++] = c1;
    }
  }

  return util.truncateBuffer(results, n);
}
exports.UTF16ToUTF16LE = UTF16ToUTF16LE;

/**
 * UTF-16LE to UTF-16
 */
function UTF16LEToUTF16(data, options) {
  var isLE = false;
  var bom;

  if (options && options.bom) {
    var optBom = options.bom;
    if (!util.isString(optBom)) {
      optBom = 'BE';
    }

    if (optBom.charAt(0).toUpperCase() === 'B') {
      // Big-endian
      bom = [0xFE, 0xFF];
    } else {
      // Little-endian
      bom = [0xFF, 0xFE];
      isLE = true;
    }
  }

  var len = data && data.length;
  var i = 0;
  var results = createBuffer(8, len + 2);
  var n = 0;

  if (len >= 2 &&
      ((data[0] === 0xFE && data[1] === 0xFF) ||
       (data[0] === 0xFF && data[1] === 0xFE))
  ) {
    i = 2;
  }

  if (bom) {
    results[n++] = bom[0];
    results[n++] = bom[1];
  }

  var c1, c2;
  while (i < len) {
    c1 = data[i++];
    c2 = data[i++];

    if (isLE) {
      results[n++] = c1;
      results[n++] = c2;
    } else {
      results[n++] = c2;
      results[n++] = c1;
    }
  }

  return util.truncateBuffer(results, n);
}
exports.UTF16LEToUTF16 = UTF16LEToUTF16;

/**
 * UTF-16BE to UTF-16LE
 */
function UTF16BEToUTF16LE(data) {
  var i = 0;
  var len = data && data.length;
  var c1, c2;
  var results = createBuffer(8, len);
  var n = 0;

  if (len >= 2 &&
      ((data[0] === 0xFE && data[1] === 0xFF) ||
       (data[0] === 0xFF && data[1] === 0xFE))
  ) {
    i = 2;
  }

  while (i < len) {
    c1 = data[i++];
    c2 = data[i++];
    results[n++] = c2;
    results[n++] = c1;
  }

  return util.truncateBuffer(results, n);
}
exports.UTF16BEToUTF16LE = UTF16BEToUTF16LE;

/**
 * UTF-16LE to UTF-16BE
 */
function UTF16LEToUTF16BE(data) {
  return UTF16BEToUTF16LE(data);
}
exports.UTF16LEToUTF16BE = UTF16LEToUTF16BE;

/**
 * UTF-16 (JavaScript Unicode array) to JIS
 */
function UNICODEToJIS(data, options) {
  return UTF8ToJIS(UNICODEToUTF8(data), options);
}
exports.UNICODEToJIS = UNICODEToJIS;

/**
 * JIS to UTF-16 (JavaScript Unicode array)
 */
function JISToUNICODE(data) {
  return UTF8ToUNICODE(JISToUTF8(data));
}
exports.JISToUNICODE = JISToUNICODE;

/**
 * UTF-16 (JavaScript Unicode array) to EUCJP
 */
function UNICODEToEUCJP(data, options) {
  return UTF8ToEUCJP(UNICODEToUTF8(data), options);
}
exports.UNICODEToEUCJP = UNICODEToEUCJP;

/**
 * EUCJP to UTF-16 (JavaScript Unicode array)
 */
function EUCJPToUNICODE(data) {
  return UTF8ToUNICODE(EUCJPToUTF8(data));
}
exports.EUCJPToUNICODE = EUCJPToUNICODE;

/**
 * UTF-16 (JavaScript Unicode array) to SJIS
 */
function UNICODEToSJIS(data, options) {
  return UTF8ToSJIS(UNICODEToUTF8(data), options);
}
exports.UNICODEToSJIS = UNICODEToSJIS;

/**
 * SJIS to UTF-16 (JavaScript Unicode array)
 */
function SJISToUNICODE(data) {
  return UTF8ToUNICODE(SJISToUTF8(data));
}
exports.SJISToUNICODE = SJISToUNICODE;

/**
 * UTF-8 to UTF-16
 */
function UTF8ToUTF16(data, options) {
  return UNICODEToUTF16(UTF8ToUNICODE(data), options);
}
exports.UTF8ToUTF16 = UTF8ToUTF16;

/**
 * UTF-16 to UTF-8
 */
function UTF16ToUTF8(data) {
  return UNICODEToUTF8(UTF16ToUNICODE(data));
}
exports.UTF16ToUTF8 = UTF16ToUTF8;

/**
 * UTF-8 to UTF-16BE
 */
function UTF8ToUTF16BE(data) {
  return UNICODEToUTF16BE(UTF8ToUNICODE(data));
}
exports.UTF8ToUTF16BE = UTF8ToUTF16BE;

/**
 * UTF-16BE to UTF-8
 */
function UTF16BEToUTF8(data) {
  return UNICODEToUTF8(UTF16BEToUNICODE(data));
}
exports.UTF16BEToUTF8 = UTF16BEToUTF8;

/**
 * UTF-8 to UTF-16LE
 */
function UTF8ToUTF16LE(data) {
  return UNICODEToUTF16LE(UTF8ToUNICODE(data));
}
exports.UTF8ToUTF16LE = UTF8ToUTF16LE;

/**
 * UTF-16LE to UTF-8
 */
function UTF16LEToUTF8(data) {
  return UNICODEToUTF8(UTF16LEToUNICODE(data));
}
exports.UTF16LEToUTF8 = UTF16LEToUTF8;

/**
 * JIS to UTF-16
 */
function JISToUTF16(data, options) {
  return UTF8ToUTF16(JISToUTF8(data), options);
}
exports.JISToUTF16 = JISToUTF16;

/**
 * UTF-16 to JIS
 */
function UTF16ToJIS(data, options) {
  return UTF8ToJIS(UTF16ToUTF8(data), options);
}
exports.UTF16ToJIS = UTF16ToJIS;

/**
 * JIS to UTF-16BE
 */
function JISToUTF16BE(data) {
  return UTF8ToUTF16BE(JISToUTF8(data));
}
exports.JISToUTF16BE = JISToUTF16BE;

/**
 * UTF-16BE to JIS
 */
function UTF16BEToJIS(data, options) {
  return UTF8ToJIS(UTF16BEToUTF8(data), options);
}
exports.UTF16BEToJIS = UTF16BEToJIS;

/**
 * JIS to UTF-16LE
 */
function JISToUTF16LE(data) {
  return UTF8ToUTF16LE(JISToUTF8(data));
}
exports.JISToUTF16LE = JISToUTF16LE;

/**
 * UTF-16LE to JIS
 */
function UTF16LEToJIS(data, options) {
  return UTF8ToJIS(UTF16LEToUTF8(data), options);
}
exports.UTF16LEToJIS = UTF16LEToJIS;

/**
 * EUC-JP to UTF-16
 */
function EUCJPToUTF16(data, options) {
  return UTF8ToUTF16(EUCJPToUTF8(data), options);
}
exports.EUCJPToUTF16 = EUCJPToUTF16;

/**
 * UTF-16 to EUC-JP
 */
function UTF16ToEUCJP(data, options) {
  return UTF8ToEUCJP(UTF16ToUTF8(data), options);
}
exports.UTF16ToEUCJP = UTF16ToEUCJP;

/**
 * EUC-JP to UTF-16BE
 */
function EUCJPToUTF16BE(data) {
  return UTF8ToUTF16BE(EUCJPToUTF8(data));
}
exports.EUCJPToUTF16BE = EUCJPToUTF16BE;

/**
 * UTF-16BE to EUC-JP
 */
function UTF16BEToEUCJP(data, options) {
  return UTF8ToEUCJP(UTF16BEToUTF8(data), options);
}
exports.UTF16BEToEUCJP = UTF16BEToEUCJP;

/**
 * EUC-JP to UTF-16LE
 */
function EUCJPToUTF16LE(data) {
  return UTF8ToUTF16LE(EUCJPToUTF8(data));
}
exports.EUCJPToUTF16LE = EUCJPToUTF16LE;

/**
 * UTF-16LE to EUC-JP
 */
function UTF16LEToEUCJP(data, options) {
  return UTF8ToEUCJP(UTF16LEToUTF8(data), options);
}
exports.UTF16LEToEUCJP = UTF16LEToEUCJP;

/**
 * SJIS to UTF-16
 */
function SJISToUTF16(data, options) {
  return UTF8ToUTF16(SJISToUTF8(data), options);
}
exports.SJISToUTF16 = SJISToUTF16;

/**
 * UTF-16 to SJIS
 */
function UTF16ToSJIS(data, options) {
  return UTF8ToSJIS(UTF16ToUTF8(data), options);
}
exports.UTF16ToSJIS = UTF16ToSJIS;

/**
 * SJIS to UTF-16BE
 */
function SJISToUTF16BE(data) {
  return UTF8ToUTF16BE(SJISToUTF8(data));
}
exports.SJISToUTF16BE = SJISToUTF16BE;

/**
 * UTF-16BE to SJIS
 */
function UTF16BEToSJIS(data, options) {
  return UTF8ToSJIS(UTF16BEToUTF8(data), options);
}
exports.UTF16BEToSJIS = UTF16BEToSJIS;

/**
 * SJIS to UTF-16LE
 */
function SJISToUTF16LE(data) {
  return UTF8ToUTF16LE(SJISToUTF8(data));
}
exports.SJISToUTF16LE = SJISToUTF16LE;

/**
 * UTF-16LE to SJIS
 */
function UTF16LEToSJIS(data, options) {
  return UTF8ToSJIS(UTF16LEToUTF8(data), options);
}
exports.UTF16LEToSJIS = UTF16LEToSJIS;

/**
 * Remaps a JIS X 0212 code to the row 13 / 89-92 code (NEC special characters and
 * NEC-selected IBM extended characters) that CP932 uses for the same character.
 * Returns undefined if CP932 does not have the character.
 */
function remapJISX0212ToCP932(b1, b2) {
  var utf8 = EncodingTable.JISX0212_TO_UTF8_TABLE[(b1 << 8) + b2];
  return EncodingTable.UTF8_TO_JIS_TABLE[utf8];
}

function canUseCreateBuffer(fallbackOption) {
  return !fallbackOption || fallbackOption === 'ignore' || fallbackOption === 'error';
}

function createBuffer(bits, size, fallbackOption) {
  if (!canUseCreateBuffer(fallbackOption)) {
    return [];
  }
  return util.createBuffer(bits, size);
}

/**
 * Fallback handler when a character can't be represented
 */
function handleFallback(results, n, bytes, fallbackOption) {
  switch (fallbackOption) {
    case 'html-entity':
    case 'html-entity-hex':
      var unicode = UTF8ToUNICODE(bytes, { asCodePoint: true })[0];
      if (unicode) {
        results[n++] = 0x26; // &
        results[n++] = 0x23; // #

        var radix = fallbackOption.slice(-3) === 'hex' ? 16 : 10;
        if (radix === 16) {
          results[n++] = 0x78; // x
        }

        var entity = unicode.toString(radix);
        for (var i = 0, len = entity.length; i < len; i++) {
          results[n++] = entity.charCodeAt(i);
        }
        results[n++] = 0x3B; // ;
      }
      break;
    case 'error':
      throw new Error('Character cannot be represented: [' + bytes.join(', ') + ']');
    case 'ignore':
      break;
  }
  return n;
}
