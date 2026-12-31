// FoodRelay temperature probe: ESP32 + DS18B20, one reading every 20 seconds.
// Wiring: DS18B20 VDD to 3V3, GND to GND, DATA to GPIO 4, with a 4.7k resistor between DATA and 3V3.
// Libraries: OneWire, DallasTemperature. Copy config.example.h to config.h and fill it in.
#include <DallasTemperature.h>
#include <HTTPClient.h>
#include <OneWire.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include "config.h"

extern const uint8_t rootca_crt_bundle_start[] asm("_binary_x509_crt_bundle_start");
extern const uint8_t rootca_crt_bundle_end[] asm("_binary_x509_crt_bundle_end");

OneWire bus(4);
DallasTemperature probe(&bus);
WiFiClientSecure tls;
WiFiClient plain;

void setup() {
  Serial.begin(115200);
  probe.begin();
  probe.setResolution(11);
  WiFi.begin(WIFI_NAME, WIFI_PASSWORD);
#if ESP_ARDUINO_VERSION_MAJOR >= 3
  tls.setCACertBundle(rootca_crt_bundle_start, rootca_crt_bundle_end - rootca_crt_bundle_start);
#else
  tls.setCACertBundle(rootca_crt_bundle_start);
#endif
}

void loop() {
  probe.requestTemperatures();
  // An unplugged probe reads -127 and a reset one reads 85. Send them as they are:
  // the server knows both mean "no reading" and asks for the food to be measured by hand.
  float celsius = probe.getTempCByIndex(0);
  Serial.printf("%.1f C\n", celsius);

  if (WiFi.status() == WL_CONNECTED) {
    String url = String(SERVER_URL) + "/api/sensor";
    HTTPClient http;
    if (url.startsWith("https")) http.begin(tls, url); else http.begin(plain, url);
    http.addHeader("Content-Type", "application/json");
    http.addHeader("X-Device-Key", DEVICE_KEY);
    char body[160];
    snprintf(body, sizeof body, "{\"session\":\"%s\",\"volunteer\":\"%s\",\"temp_c\":%.1f}", RESCUE_ID, VOLUNTEER_ID, celsius);
    Serial.printf("Server answered %d\n", http.POST(body));
    http.end();
  } else {
    WiFi.reconnect();
  }
  delay(20000);
}
