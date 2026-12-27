// Made by research/resumes/calibrate.mjs from 443 real resumes labelled by their title lines (2026-12-25). Do not edit by hand.
// gate: the relevance read as 0 and as 1 by the hold-back. requirements.scale: per field, how much Requirements is scaled so fields are comparable (reference is
// the 75th percentile of Requirements over all fields' own roles before scaling). Fields with fewer than 15 resumes are not scaled.
export const CALIBRATION = {
 "resumes": 443,
 "gate": {
  "low": 0.26,
  "high": 0.67
 },
 "requirements": {
  "reference": 0.171,
  "pooled": 1,
  "scale": {
   "Software": 0.69,
   "Hardware": 1.19,
   "Business": 1.51,
   "Data and AI": 0.65,
   "Engineering": 1.9
  }
 },
 "fit": {
  "Software": {
   "resumes": 194,
   "q": [
    0,
    0,
    0,
    0,
    0,
    0.002,
    0.005,
    0.008,
    0.012,
    0.018,
    0.022,
    0.03,
    0.042,
    0.057,
    0.088,
    0.106,
    0.13,
    0.159,
    0.2,
    0.254,
    0.446
   ]
  },
  "Hardware": {
   "resumes": 35,
   "q": [
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0.003,
    0.009,
    0.014,
    0.021,
    0.026,
    0.032,
    0.035,
    0.041,
    0.052,
    0.132,
    0.139,
    0.173,
    0.293,
    0.35
   ]
  },
  "Business": {
   "resumes": 130,
   "q": [
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0.007,
    0.017,
    0.022,
    0.029,
    0.036,
    0.049,
    0.062,
    0.072,
    0.093,
    0.121,
    0.16,
    0.216,
    0.322,
    0.695
   ]
  },
  "Data and AI": {
   "resumes": 29,
   "q": [
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0.001,
    0.015,
    0.028,
    0.041,
    0.062,
    0.072,
    0.075,
    0.133,
    0.141,
    0.191,
    0.25,
    0.325,
    0.329,
    0.341
   ]
  },
  "Engineering": {
   "resumes": 31,
   "q": [
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0.002,
    0.013,
    0.043,
    0.054,
    0.123,
    0.13,
    0.2,
    0.223
   ]
  }
 },
 "quality": {
  "resumes": 612,
  "q": [
   0.249,
   0.362,
   0.386,
   0.412,
   0.421,
   0.433,
   0.443,
   0.454,
   0.471,
   0.482,
   0.499,
   0.512,
   0.523,
   0.534,
   0.543,
   0.56,
   0.582,
   0.599,
   0.639,
   0.697,
   0.853
  ]
 },
 "onePage": {
  "fit": {
   "Data and AI": {
    "resumes": 16,
    "q": [
     0,
     0.004,
     0.036,
     0.039,
     0.062,
     0.105,
     0.12,
     0.122,
     0.144,
     0.198,
     0.243,
     0.244,
     0.273,
     0.276,
     0.287,
     0.309,
     0.309,
     0.326,
     0.36,
     0.387,
     0.408
    ]
   },
   "Software": {
    "resumes": 43,
    "q": [
     0,
     0,
     0.015,
     0.024,
     0.036,
     0.065,
     0.099,
     0.146,
     0.165,
     0.179,
     0.192,
     0.199,
     0.229,
     0.257,
     0.287,
     0.302,
     0.325,
     0.35,
     0.382,
     0.453,
     0.525
    ]
   }
  },
  "quality": {
   "resumes": 109,
   "q": [
    0.396,
    0.488,
    0.509,
    0.533,
    0.542,
    0.573,
    0.596,
    0.608,
    0.613,
    0.623,
    0.64,
    0.664,
    0.68,
    0.689,
    0.715,
    0.723,
    0.733,
    0.751,
    0.8,
    0.879,
    0.932
   ]
  }
 }
};
