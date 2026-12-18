/**
 * All-India States & Union Territories registry (28 States + 8 Union Territories),
 * dynamic location record builder, and recent-search storage helpers.
 *
 * Preserves the 37-city reference catalogue untouched while enabling dynamic
 * search and browsing for any state, district, city, town, village, or locality
 * across India.
 */

import { ALL_INDIAN_CITIES } from './telemetry/cityCatalogue.js';
import { haversineKm } from './winter/stationComparison.js';

const RECENT_STORAGE_KEY = 'pureair_recent_locations_v1';
const MAX_RECENT_LOCATIONS = 8;

/**
 * Complete directory of all 28 Indian States and 8 Union Territories
 * with representative districts/cities/towns for browsing without typing.
 *
 * @type {Array<{
 *   code: string,
 *   name: string,
 *   type: 'state' | 'ut',
 *   region: string,
 *   capital: string,
 *   lat: number,
 *   lon: number,
 *   locations: Array<{ name: string, nameHi?: string, district: string, lat: number, lon: number, hasCpcbHub?: boolean, cpcbStationName?: string }>
 * }>}
 */
export const INDIA_STATES_AND_UTS = [
  {
    code: 'AP',
    name: 'Andhra Pradesh',
    type: 'state',
    region: 'South India',
    capital: 'Amaravati',
    lat: 16.5062,
    lon: 80.648,
    locations: [
      { name: 'Visakhapatnam', district: 'Visakhapatnam', lat: 17.6868, lon: 83.2185 },
      { name: 'Vijayawada', district: 'NTR', lat: 16.5062, lon: 80.648 },
      { name: 'Tirupati', district: 'Tirupati', lat: 13.6288, lon: 79.4192 }
    ]
  },
  {
    code: 'AR',
    name: 'Arunachal Pradesh',
    type: 'state',
    region: 'Northeast India',
    capital: 'Itanagar',
    lat: 27.0844,
    lon: 93.6053,
    locations: [
      { name: 'Itanagar', district: 'Papum Pare', lat: 27.0844, lon: 93.6053 },
      { name: 'Naharlagun', district: 'Papum Pare', lat: 27.1047, lon: 93.6952 }
    ]
  },
  {
    code: 'AS',
    name: 'Assam',
    type: 'state',
    region: 'Northeast India',
    capital: 'Dispur',
    lat: 26.1445,
    lon: 91.7362,
    locations: [
      { name: 'Guwahati', district: 'Kamrup Metropolitan', lat: 26.1445, lon: 91.7362 },
      { name: 'Dibrugarh', district: 'Dibrugarh', lat: 27.4728, lon: 94.912 },
      { name: 'Silchar', district: 'Cachar', lat: 24.8333, lon: 92.7789 }
    ]
  },
  {
    code: 'BR',
    name: 'Bihar',
    type: 'state',
    region: 'East India',
    capital: 'Patna',
    lat: 25.5941,
    lon: 85.1376,
    locations: [
      { name: 'Patna', district: 'Patna', lat: 25.5941, lon: 85.1376 },
      { name: 'Gaya', district: 'Gaya', lat: 24.7914, lon: 85.0002 },
      { name: 'Muzaffarpur', district: 'Muzaffarpur', lat: 26.1209, lon: 85.3647 },
      { name: 'Bhagalpur', district: 'Bhagalpur', lat: 25.2425, lon: 86.9842 }
    ]
  },
  {
    code: 'CG',
    name: 'Chhattisgarh',
    type: 'state',
    region: 'Central India',
    capital: 'Raipur',
    lat: 21.2514,
    lon: 81.6296,
    locations: [
      { name: 'Raipur', district: 'Raipur', lat: 21.2514, lon: 81.6296 },
      { name: 'Bilaspur', district: 'Bilaspur', lat: 22.0797, lon: 82.1409 },
      { name: 'Bhilai', district: 'Durg', lat: 21.1938, lon: 81.3509 }
    ]
  },
  {
    code: 'GA',
    name: 'Goa',
    type: 'state',
    region: 'West India',
    capital: 'Panaji',
    lat: 15.4909,
    lon: 73.8278,
    locations: [
      { name: 'Panaji', district: 'North Goa', lat: 15.4909, lon: 73.8278 },
      { name: 'Margao', district: 'South Goa', lat: 15.2832, lon: 73.9862 }
    ]
  },
  {
    code: 'GJ',
    name: 'Gujarat',
    type: 'state',
    region: 'West India',
    capital: 'Gandhinagar',
    lat: 23.2156,
    lon: 72.6369,
    locations: [
      { name: 'Ahmedabad', district: 'Ahmedabad', lat: 23.0225, lon: 72.5714 },
      { name: 'Surat', district: 'Surat', lat: 21.1702, lon: 72.8311 },
      { name: 'Vadodara', district: 'Vadodara', lat: 22.3072, lon: 73.1812 },
      { name: 'Rajkot', district: 'Rajkot', lat: 22.3039, lon: 70.8022 }
    ]
  },
  {
    code: 'HR',
    name: 'Haryana',
    type: 'state',
    region: 'North India',
    capital: 'Chandigarh',
    lat: 28.4595,
    lon: 77.0266,
    locations: [
      { name: 'Gurugram', district: 'Gurugram', lat: 28.4595, lon: 77.0266 },
      { name: 'Faridabad', district: 'Faridabad', lat: 28.4089, lon: 77.3178 },
      { name: 'Panipat', district: 'Panipat', lat: 29.3909, lon: 76.9635 },
      { name: 'Hisar', district: 'Hisar', lat: 29.1492, lon: 75.7217 }
    ]
  },
  {
    code: 'HP',
    name: 'Himachal Pradesh',
    type: 'state',
    region: 'Himalayan North',
    capital: 'Shimla',
    lat: 31.1048,
    lon: 77.1734,
    locations: [
      { name: 'Shimla', district: 'Shimla', lat: 31.1048, lon: 77.1734 },
      { name: 'Baddi', district: 'Solan', lat: 30.9578, lon: 76.7914 },
      { name: 'Dharamshala', district: 'Kangra', lat: 32.219, lon: 76.3234 }
    ]
  },
  {
    code: 'JH',
    name: 'Jharkhand',
    type: 'state',
    region: 'East India',
    capital: 'Ranchi',
    lat: 23.3441,
    lon: 85.3096,
    locations: [
      { name: 'Ranchi', district: 'Ranchi', lat: 23.3441, lon: 85.3096 },
      { name: 'Jamshedpur', district: 'East Singhbhum', lat: 22.8046, lon: 86.2029 },
      { name: 'Dhanbad', district: 'Dhanbad', lat: 23.7957, lon: 86.4304 }
    ]
  },
  {
    code: 'KA',
    name: 'Karnataka',
    type: 'state',
    region: 'South India',
    capital: 'Bengaluru',
    lat: 12.9716,
    lon: 77.5946,
    locations: [
      { name: 'Bengaluru', district: 'Bengaluru Urban', lat: 12.9716, lon: 77.5946 },
      { name: 'Mysuru', district: 'Mysuru', lat: 12.2958, lon: 76.6394 },
      { name: 'Hubballi', district: 'Dharwad', lat: 15.3647, lon: 75.124 }
    ]
  },
  {
    code: 'KL',
    name: 'Kerala',
    type: 'state',
    region: 'South India',
    capital: 'Thiruvananthapuram',
    lat: 8.5241,
    lon: 76.9366,
    locations: [
      { name: 'Kochi', district: 'Ernakulam', lat: 9.9312, lon: 76.2673 },
      { name: 'Thiruvananthapuram', district: 'Thiruvananthapuram', lat: 8.5241, lon: 76.9366 },
      { name: 'Kozhikode', district: 'Kozhikode', lat: 11.2588, lon: 75.7804 }
    ]
  },
  {
    code: 'MP',
    name: 'Madhya Pradesh',
    type: 'state',
    region: 'Central India',
    capital: 'Bhopal',
    lat: 23.2599,
    lon: 77.4126,
    locations: [
      { name: 'Bhopal', district: 'Bhopal', lat: 23.2599, lon: 77.4126 },
      { name: 'Indore', district: 'Indore', lat: 22.7196, lon: 75.8577 },
      { name: 'Gwalior', district: 'Gwalior', lat: 26.2183, lon: 78.1828 },
      { name: 'Jabalpur', district: 'Jabalpur', lat: 23.1815, lon: 79.9864 }
    ]
  },
  {
    code: 'MH',
    name: 'Maharashtra',
    type: 'state',
    region: 'West India',
    capital: 'Mumbai',
    lat: 19.076,
    lon: 72.8777,
    locations: [
      { name: 'Mumbai', district: 'Mumbai Suburban', lat: 19.076, lon: 72.8777 },
      { name: 'Pune', district: 'Pune', lat: 18.5204, lon: 73.8567 },
      { name: 'Nagpur', district: 'Nagpur', lat: 21.1458, lon: 79.0882 },
      { name: 'Nashik', district: 'Nashik', lat: 19.9975, lon: 73.7898 }
    ]
  },
  {
    code: 'MN',
    name: 'Manipur',
    type: 'state',
    region: 'Northeast India',
    capital: 'Imphal',
    lat: 24.817,
    lon: 93.9368,
    locations: [{ name: 'Imphal', district: 'Imphal West', lat: 24.817, lon: 93.9368 }]
  },
  {
    code: 'ML',
    name: 'Meghalaya',
    type: 'state',
    region: 'Northeast India',
    capital: 'Shillong',
    lat: 25.5788,
    lon: 91.8933,
    locations: [{ name: 'Shillong', district: 'East Khasi Hills', lat: 25.5788, lon: 91.8933 }]
  },
  {
    code: 'MZ',
    name: 'Mizoram',
    type: 'state',
    region: 'Northeast India',
    capital: 'Aizawl',
    lat: 23.7271,
    lon: 92.7176,
    locations: [{ name: 'Aizawl', district: 'Aizawl', lat: 23.7271, lon: 92.7176 }]
  },
  {
    code: 'NL',
    name: 'Nagaland',
    type: 'state',
    region: 'Northeast India',
    capital: 'Kohima',
    lat: 25.6751,
    lon: 94.1086,
    locations: [
      { name: 'Kohima', district: 'Kohima', lat: 25.6751, lon: 94.1086 },
      { name: 'Dimapur', district: 'Dimapur', lat: 25.9091, lon: 93.7266 }
    ]
  },
  {
    code: 'OD',
    name: 'Odisha',
    type: 'state',
    region: 'East India',
    capital: 'Bhubaneswar',
    lat: 20.2961,
    lon: 85.8245,
    locations: [
      { name: 'Bhubaneswar', district: 'Khordha', lat: 20.2961, lon: 85.8245 },
      { name: 'Cuttack', district: 'Cuttack', lat: 20.4625, lon: 85.883 },
      { name: 'Rourkela', district: 'Sundargarh', lat: 22.2604, lon: 84.8536 }
    ]
  },
  {
    code: 'PB',
    name: 'Punjab',
    type: 'state',
    region: 'North India',
    capital: 'Chandigarh',
    lat: 30.901,
    lon: 75.8573,
    locations: [
      { name: 'Ludhiana', district: 'Ludhiana', lat: 30.901, lon: 75.8573 },
      { name: 'Amritsar', district: 'Amritsar', lat: 31.634, lon: 74.8723 },
      { name: 'Jalandhar', district: 'Jalandhar', lat: 31.326, lon: 75.5762 }
    ]
  },
  {
    code: 'RJ',
    name: 'Rajasthan',
    type: 'state',
    region: 'North India',
    capital: 'Jaipur',
    lat: 26.9124,
    lon: 75.7873,
    locations: [
      { name: 'Jaipur', district: 'Jaipur', lat: 26.9124, lon: 75.7873 },
      { name: 'Jodhpur', district: 'Jodhpur', lat: 26.2389, lon: 73.0243 },
      { name: 'Kota', district: 'Kota', lat: 25.2138, lon: 75.8648 },
      { name: 'Udaipur', district: 'Udaipur', lat: 24.5854, lon: 73.7125 }
    ]
  },
  {
    code: 'SK',
    name: 'Sikkim',
    type: 'state',
    region: 'Northeast India',
    capital: 'Gangtok',
    lat: 27.3389,
    lon: 88.6065,
    locations: [{ name: 'Gangtok', district: 'Gangtok', lat: 27.3389, lon: 88.6065 }]
  },
  {
    code: 'TN',
    name: 'Tamil Nadu',
    type: 'state',
    region: 'South India',
    capital: 'Chennai',
    lat: 13.0827,
    lon: 80.2707,
    locations: [
      { name: 'Chennai', district: 'Chennai', lat: 13.0827, lon: 80.2707 },
      { name: 'Coimbatore', district: 'Coimbatore', lat: 11.0168, lon: 76.9558 },
      { name: 'Madurai', district: 'Madurai', lat: 9.9252, lon: 78.1198 }
    ]
  },
  {
    code: 'TS',
    name: 'Telangana',
    type: 'state',
    region: 'South India',
    capital: 'Hyderabad',
    lat: 17.385,
    lon: 78.4867,
    locations: [
      { name: 'Hyderabad', district: 'Hyderabad', lat: 17.385, lon: 78.4867 },
      { name: 'Warangal', district: 'Hanumakonda', lat: 17.9689, lon: 79.5941 }
    ]
  },
  {
    code: 'TR',
    name: 'Tripura',
    type: 'state',
    region: 'Northeast India',
    capital: 'Agartala',
    lat: 23.8315,
    lon: 91.2868,
    locations: [{ name: 'Agartala', district: 'West Tripura', lat: 23.8315, lon: 91.2868 }]
  },
  {
    code: 'UP',
    name: 'Uttar Pradesh',
    type: 'state',
    region: 'North India',
    capital: 'Lucknow',
    lat: 26.8467,
    lon: 80.9462,
    locations: [
      {
        name: 'Lucknow',
        nameHi: 'लखनऊ',
        district: 'Lucknow',
        lat: 26.8467,
        lon: 80.9462,
        hasCpcbHub: true,
        cpcbStationName: 'Lalbagh / Talkatora CAAQMS, Lucknow'
      },
      {
        name: 'Kanpur',
        nameHi: 'कानपुर',
        district: 'Kanpur Nagar',
        lat: 26.4499,
        lon: 80.3319,
        hasCpcbHub: true,
        cpcbStationName: 'Nehru Nagar / IITK CAAQMS, Kanpur'
      },
      {
        name: 'Kalyanpur, Kanpur',
        nameHi: 'कल्याणपुर, कानपुर',
        district: 'Kanpur Nagar',
        lat: 26.5037,
        lon: 80.2526
      },
      { name: 'Kannauj', nameHi: 'कन्नौज', district: 'Kannauj', lat: 27.0552, lon: 79.9181 },
      {
        name: 'Khudlapur',
        nameHi: 'खुदलापुर',
        district: 'Kannauj',
        lat: 27.1024,
        lon: 79.7509
      },
      {
        name: 'Jalalabad (Kannauj)',
        nameHi: 'जलालाबाद (कन्नौज)',
        district: 'Kannauj',
        lat: 27.1011,
        lon: 79.7808
      },
      {
        name: 'Gursahaiganj',
        nameHi: 'गुरसहायगंज',
        district: 'Kannauj',
        lat: 27.1178,
        lon: 79.7316
      },
      {
        name: 'Chhibramau',
        nameHi: 'छिबरामऊ',
        district: 'Kannauj',
        lat: 27.0776,
        lon: 79.5857
      },
      { name: 'Tirwa', nameHi: 'तिर्वा', district: 'Kannauj', lat: 26.9065, lon: 79.7062 },
      { name: 'Saurikh', nameHi: 'सौरिख', district: 'Kannauj', lat: 27.0305, lon: 79.489 },
      {
        name: 'Farrukhabad',
        nameHi: 'फर्रुखाबाद',
        district: 'Farrukhabad',
        lat: 27.3917,
        lon: 79.5801
      },
      { name: 'Hardoi', nameHi: 'हरदोई', district: 'Hardoi', lat: 27.3958, lon: 80.1312 },
      { name: 'Etawah', nameHi: 'इटावा', district: 'Etawah', lat: 26.7855, lon: 79.0215 },
      { name: 'Mainpuri', nameHi: 'मैनपुरी', district: 'Mainpuri', lat: 27.2286, lon: 79.0252 },
      { name: 'Auraiya', nameHi: 'औरैया', district: 'Auraiya', lat: 26.4655, lon: 79.5091 },
      { name: 'Fatehpur', nameHi: 'फतेहपुर', district: 'Fatehpur', lat: 25.928, lon: 80.813 },
      { name: 'Unnao', nameHi: 'उन्नाव', district: 'Unnao', lat: 26.5464, lon: 80.4879 },
      {
        name: 'Varanasi',
        nameHi: 'वाराणसी',
        district: 'Varanasi',
        lat: 25.3176,
        lon: 82.9739,
        hasCpcbHub: true,
        cpcbStationName: 'Ardhali Bazar CAAQMS, Varanasi'
      },
      {
        name: 'Prayagraj',
        nameHi: 'प्रयागराज',
        district: 'Prayagraj',
        lat: 25.4358,
        lon: 81.8463,
        hasCpcbHub: true,
        cpcbStationName: 'Motilal Nehru NIT CAAQMS, Prayagraj'
      },
      {
        name: 'Agra',
        nameHi: 'आगरा',
        district: 'Agra',
        lat: 27.1767,
        lon: 78.0081,
        hasCpcbHub: true,
        cpcbStationName: 'Sanjay Place CAAQMS, Agra'
      },
      {
        name: 'Noida',
        nameHi: 'नोएडा',
        district: 'Gautam Buddha Nagar',
        lat: 28.5355,
        lon: 77.391,
        hasCpcbHub: true,
        cpcbStationName: 'Sector 62 CAAQMS, Noida'
      },
      {
        name: 'Gorakhpur',
        nameHi: 'गोरखपुर',
        district: 'Gorakhpur',
        lat: 26.7606,
        lon: 83.3732,
        hasCpcbHub: true,
        cpcbStationName: 'MMMUT CAAQMS, Gorakhpur'
      },
      {
        name: 'Meerut',
        nameHi: 'मेरठ',
        district: 'Meerut',
        lat: 28.9845,
        lon: 77.7064,
        hasCpcbHub: true,
        cpcbStationName: 'Ganga Nagar CAAQMS, Meerut'
      },
      {
        name: 'Bareilly',
        nameHi: 'बरेली',
        district: 'Bareilly',
        lat: 28.367,
        lon: 79.4304,
        hasCpcbHub: true,
        cpcbStationName: 'Civil Lines CAAQMS, Bareilly'
      },
      {
        name: 'Jhansi',
        nameHi: 'झांसी',
        district: 'Jhansi',
        lat: 25.4484,
        lon: 78.5685,
        hasCpcbHub: true,
        cpcbStationName: 'Shivaji Nagar CAAQMS, Jhansi'
      },
      { name: 'Ayodhya', nameHi: 'अयोध्या', district: 'Ayodhya', lat: 26.7922, lon: 82.1998 },
      { name: 'Mathura', nameHi: 'मथुरा', district: 'Mathura', lat: 27.4924, lon: 77.6737 }
    ]
  },
  {
    code: 'UK',
    name: 'Uttarakhand',
    type: 'state',
    region: 'Himalayan North',
    capital: 'Dehradun',
    lat: 30.3165,
    lon: 78.0322,
    locations: [
      { name: 'Dehradun', district: 'Dehradun', lat: 30.3165, lon: 78.0322 },
      { name: 'Haridwar', district: 'Haridwar', lat: 29.9457, lon: 78.1642 },
      { name: 'Haldwani', district: 'Nainital', lat: 29.2183, lon: 79.513 }
    ]
  },
  {
    code: 'WB',
    name: 'West Bengal',
    type: 'state',
    region: 'East India',
    capital: 'Kolkata',
    lat: 22.5726,
    lon: 88.3639,
    locations: [
      { name: 'Kolkata', district: 'Kolkata', lat: 22.5726, lon: 88.3639 },
      { name: 'Howrah', district: 'Howrah', lat: 22.5958, lon: 88.2636 },
      { name: 'Siliguri', district: 'Darjeeling', lat: 26.7271, lon: 88.3953 },
      { name: 'Asansol', district: 'Paschim Bardhaman', lat: 23.6739, lon: 86.9524 }
    ]
  },
  // ---- 8 Union Territories ----
  {
    code: 'AN',
    name: 'Andaman and Nicobar Islands',
    type: 'ut',
    region: 'Island Territory',
    capital: 'Sri Vijaya Puram',
    lat: 11.6234,
    lon: 92.7265,
    locations: [
      {
        name: 'Sri Vijaya Puram (Port Blair)',
        district: 'South Andaman',
        lat: 11.6234,
        lon: 92.7265
      }
    ]
  },
  {
    code: 'CH',
    name: 'Chandigarh',
    type: 'ut',
    region: 'North India',
    capital: 'Chandigarh',
    lat: 30.7333,
    lon: 76.7794,
    locations: [{ name: 'Chandigarh', district: 'Chandigarh', lat: 30.7333, lon: 76.7794 }]
  },
  {
    code: 'DN',
    name: 'Dadra and Nagar Haveli and Daman and Diu',
    type: 'ut',
    region: 'West India',
    capital: 'Daman',
    lat: 20.3974,
    lon: 72.8328,
    locations: [
      { name: 'Daman', district: 'Daman', lat: 20.3974, lon: 72.8328 },
      { name: 'Silvassa', district: 'Dadra and Nagar Haveli', lat: 20.2763, lon: 73.0083 }
    ]
  },
  {
    code: 'DL',
    name: 'Delhi',
    type: 'ut',
    region: 'North India',
    capital: 'New Delhi',
    lat: 28.6139,
    lon: 77.209,
    locations: [
      { name: 'New Delhi', district: 'New Delhi', lat: 28.6139, lon: 77.209 },
      { name: 'Anand Vihar', district: 'East Delhi', lat: 28.6469, lon: 77.316 },
      { name: 'Dwarka', district: 'South West Delhi', lat: 28.5921, lon: 77.046 }
    ]
  },
  {
    code: 'JK',
    name: 'Jammu and Kashmir',
    type: 'ut',
    region: 'Himalayan North',
    capital: 'Srinagar',
    lat: 34.0837,
    lon: 74.7973,
    locations: [
      { name: 'Srinagar', district: 'Srinagar', lat: 34.0837, lon: 74.7973 },
      { name: 'Jammu', district: 'Jammu', lat: 32.7266, lon: 74.857 }
    ]
  },
  {
    code: 'LA',
    name: 'Ladakh',
    type: 'ut',
    region: 'Himalayan North',
    capital: 'Leh',
    lat: 34.1526,
    lon: 77.5771,
    locations: [
      { name: 'Leh', district: 'Leh', lat: 34.1526, lon: 77.5771 },
      { name: 'Kargil', district: 'Kargil', lat: 34.5539, lon: 76.1349 }
    ]
  },
  {
    code: 'LD',
    name: 'Lakshadweep',
    type: 'ut',
    region: 'Island Territory',
    capital: 'Kavaratti',
    lat: 10.5593,
    lon: 72.6358,
    locations: [{ name: 'Kavaratti', district: 'Lakshadweep', lat: 10.5593, lon: 72.6358 }]
  },
  {
    code: 'PY',
    name: 'Puducherry',
    type: 'ut',
    region: 'South India',
    capital: 'Puducherry',
    lat: 11.9416,
    lon: 79.8083,
    locations: [{ name: 'Puducherry', district: 'Puducherry', lat: 11.9416, lon: 79.8083 }]
  }
];

export const POPULAR_INDIA_LOCATIONS = [
  { name: 'Delhi NCR', state: 'Delhi', district: 'New Delhi', lat: 28.6139, lon: 77.209 },
  { name: 'Kanpur', state: 'Uttar Pradesh', district: 'Kanpur Nagar', lat: 26.4499, lon: 80.3319 },
  { name: 'Lucknow', state: 'Uttar Pradesh', district: 'Lucknow', lat: 26.8467, lon: 80.9462 },
  { name: 'Varanasi', state: 'Uttar Pradesh', district: 'Varanasi', lat: 25.3176, lon: 82.9739 },
  { name: 'Mumbai', state: 'Maharashtra', district: 'Mumbai', lat: 19.076, lon: 72.8777 },
  {
    name: 'Bengaluru',
    state: 'Karnataka',
    district: 'Bengaluru Urban',
    lat: 12.9716,
    lon: 77.5946
  },
  { name: 'Chennai', state: 'Tamil Nadu', district: 'Chennai', lat: 13.0827, lon: 80.2707 },
  { name: 'Kolkata', state: 'West Bengal', district: 'Kolkata', lat: 22.5726, lon: 88.3639 },
  { name: 'Jaipur', state: 'Rajasthan', district: 'Jaipur', lat: 26.9124, lon: 75.7873 },
  { name: 'Patna', state: 'Bihar', district: 'Patna', lat: 25.5941, lon: 85.1376 },
  { name: 'Dehradun', state: 'Uttarakhand', district: 'Dehradun', lat: 30.3165, lon: 78.0322 }
];

/**
 * Find the nearest city from the 37-city reference catalogue.
 * @param {number} lat
 * @param {number} lon
 * @returns {{ city: import('../types').CityRecord, distanceKm: number }}
 */
export function findNearestCatalogueCity(lat, lon) {
  let bestCity = ALL_INDIAN_CITIES[0];
  let bestDist = Number.POSITIVE_INFINITY;
  for (const candidate of ALL_INDIAN_CITIES) {
    const d = haversineKm(lat, lon, candidate.lat, candidate.lon);
    if (d < bestDist) {
      bestDist = d;
      bestCity = candidate;
    }
  }
  return { city: bestCity, distanceKm: bestDist };
}

/**
 * Known official CPCB / State PCB Continuous Ambient Air Quality Monitoring
 * Station (CAAQMS) hub cities across India, used ONLY to compute actual distance
 * to the nearest verified monitoring network — NEVER to copy another city's AQI.
 */
export const KNOWN_CPCB_CAAQMS_HUBS = [
  ...ALL_INDIAN_CITIES.map((c) => ({
    name: `${c.name} CPCB/SPCB CAAQMS Hub`,
    city: c.name,
    state: c.state,
    lat: c.lat,
    lon: c.lon
  })),
  ...INDIA_STATES_AND_UTS.flatMap((s) =>
    s.locations
      .filter((loc) => loc.hasCpcbHub)
      .map((loc) => ({
        name: loc.cpcbStationName || `${loc.name} CAAQMS Hub`,
        city: loc.name,
        state: s.name,
        lat: loc.lat,
        lon: loc.lon
      }))
  )
];

/**
 * Find the nearest known official CPCB/SPCB CAAQMS hub city by Haversine distance.
 * @param {number} lat
 * @param {number} lon
 * @returns {{ name: string, city: string, state: string, lat: number, lon: number, distanceKm: number }}
 */
export function findNearestCpcbHub(lat, lon) {
  let best = KNOWN_CPCB_CAAQMS_HUBS[0];
  let bestDist = Number.POSITIVE_INFINITY;
  for (const hub of KNOWN_CPCB_CAAQMS_HUBS) {
    const d = haversineKm(lat, lon, hub.lat, hub.lon);
    if (d < bestDist) {
      bestDist = d;
      best = hub;
    }
  }
  return { ...best, distanceKm: bestDist };
}

/**
 * Convert any geocoded or browsed Indian location into a CityRecord-compatible
 * object. For locations outside the 37-city reference catalogue, baseline AQI
 * fields remain `null` so another city's AQI (such as Lucknow or Kanpur) is
 * NEVER copied onto the user's town or locality.
 *
 * @param {{
 *   id?: string,
 *   name: string,
 *   nameHi?: string,
 *   state?: string,
 *   district?: string,
 *   locality?: string,
 *   lat: number,
 *   lon: number,
 *   source?: string
 * }} loc
 * @returns {import('../types').CityRecord}
 */
export function buildDynamicCityRecord(loc) {
  const lat = Number(loc.lat);
  const lon = Number(loc.lon);
  const exactMatch = ALL_INDIAN_CITIES.find(
    (c) =>
      c.name.toLowerCase() === String(loc.name || '').toLowerCase() &&
      haversineKm(lat, lon, c.lat, c.lon) < 20
  );
  if (exactMatch) return exactMatch;

  const { city: nearest, distanceKm } = findNearestCatalogueCity(lat, lon);
  const stateObj = INDIA_STATES_AND_UTS.find(
    (s) => s.name.toLowerCase() === String(loc.state || '').toLowerCase()
  );
  const slug =
    String(loc.id || `${loc.name}-${loc.state || 'in'}`)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || `in-${lat.toFixed(2)}-${lon.toFixed(2)}`;

  return {
    id: slug,
    name: String(loc.name || nearest.name),
    nameHi: loc.nameHi || undefined,
    state: String(loc.state || stateObj?.name || 'India'),
    region: String(stateObj?.region || nearest.region),
    district: loc.district || undefined,
    locality: loc.locality || undefined,
    lat,
    lon,
    aqi: null,
    pm25: null,
    pm10: null,
    no2: null,
    temp: nearest.temp,
    humidity: nearest.humidity,
    inversionStrength: nearest.inversionStrength,
    smogType: nearest.smogType,
    status: 'Verified AQI data currently unavailable',
    color: '#64748b',
    peakSmogHours: nearest.peakSmogHours,
    safeWindow: nearest.safeWindow,
    isDynamicLocation: true,
    locationSource: loc.source || 'All-India Geocoder',
    nearestReferenceCity: nearest.name,
    nearestReferenceDistanceKm: distanceKm,
    nearestReferencePm25: nearest.pm25
  };
}

/**
 * Load recent dynamically searched Indian locations from localStorage.
 * @returns {Array<{ id: string, name: string, state: string, district?: string, locality?: string, lat: number, lon: number }>}
 */
export function loadRecentLocations() {
  try {
    const raw = globalThis.localStorage?.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_RECENT_LOCATIONS) : [];
  } catch {
    return [];
  }
}

/**
 * Save a searched Indian location into recent-searches storage.
 * @param {{ id: string, name: string, state: string, district?: string, locality?: string, lat: number, lon: number }} location
 */
export function saveRecentLocation(location) {
  try {
    const existing = loadRecentLocations();
    const deduped = [
      location,
      ...existing.filter(
        (item) =>
          item.name.toLowerCase() !== location.name.toLowerCase() ||
          item.state.toLowerCase() !== location.state.toLowerCase()
      )
    ].slice(0, MAX_RECENT_LOCATIONS);
    globalThis.localStorage?.setItem(RECENT_STORAGE_KEY, JSON.stringify(deduped));
  } catch {
    // Ignore storage errors.
  }
}
