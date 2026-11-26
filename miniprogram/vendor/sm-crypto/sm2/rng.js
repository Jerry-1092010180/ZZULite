// ZZULite adapter for sm-crypto 0.5.9: bounded, single-use CSPRNG bytes.
// Caller supplies fresh wx.getRandomValues bytes for every operation.
let source = null;
let offset = 0;
function withEntropy(bytes, operation) {
  if (source) throw new Error('Crypto operation already active');
  source = bytes; offset = 0;
  try { return operation(); }
  finally { source.fill(0); source = null; offset = 0; }
}
class SecureRandom {
  nextBytes(target) {
    if (!source || offset + target.length > source.length) throw new Error('Secure entropy unavailable');
    for (let i = 0; i < target.length; i++) target[i] = source[offset++];
  }
}
module.exports = { SecureRandom, withEntropy };
