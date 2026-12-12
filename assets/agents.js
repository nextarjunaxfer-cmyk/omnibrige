// Skill definition for the six command center agents.
// One source for the dashboard cards and the real chat system prompt.
(function () {
  'use strict';

  window.AGENT_SKILLS = {
    recon: {
      name: { id: 'Recon Lead Agent', en: 'Recon Lead Agent' },
      role: { id: 'Lead Reconnaissance', en: 'Lead Reconnaissance' },
      skill: {
        id: {
          name: 'Custom Recon Skill',
          summary: 'Enumerasi aset dan pemetaan attack surface dengan pipeline tool dari referensi.',
          steps: [
            'Tentukan root domain dan batas scope dari brief. Uji hanya sistem yang diizinkan.',
            'Jalankan <code>subfinder -d example.com -all | anew subs.txt</code>.',
            'Jalankan <code>assetfinder --subs-only example.com | anew subs.txt</code>.',
            'Probe host hidup: <code>cat subs.txt | httpx -title -tech-detect -status-code -o live_hosts.txt</code>.',
            'Kumpulkan URL historis: <code>gau example.com --subs</code> dan <code>waybackurls example.com</code>.',
            'Buang duplikat dengan <code>anew</code>, lalu kirim live_hosts.txt ke Scanner Agent.'
          ]
        },
        en: {
          name: 'Custom Recon Skill',
          summary: 'Asset enumeration and attack surface mapping with the tool pipeline from the reference.',
          steps: [
            'Set the root domain and scope from the brief. Test only systems you are allowed to test.',
            'Run <code>subfinder -d example.com -all | anew subs.txt</code>.',
            'Run <code>assetfinder --subs-only example.com | anew subs.txt</code>.',
            'Probe live hosts: <code>cat subs.txt | httpx -title -tech-detect -status-code -o live_hosts.txt</code>.',
            'Collect historical URLs: <code>gau example.com --subs</code> and <code>waybackurls example.com</code>.',
            'Remove duplicates with <code>anew</code>, then pass live_hosts.txt to the Scanner Agent.'
          ]
        }
      }
    },
    scanner: {
      name: { id: 'Scanner Agent', en: 'Scanner Agent' },
      role: { id: 'Network Scanner', en: 'Network Scanner' },
      skill: {
        id: {
          name: 'Custom Scan Skill',
          summary: 'Pemindaian port, layanan, dan TLS dengan urutan cepat ke dalam.',
          steps: [
            'Ambil live_hosts.txt dari Recon Lead Agent.',
            'Jalankan <code>naabu -list hosts.txt -top-ports 100 -o naabu_ports.txt</code>.',
            'Deteksi layanan: <code>nmap -sV -sC -p $(cat naabu_ports.txt | awk -F: \'{print $2}\' | sort -u | paste -sd,) -iL targets.txt -oA nmap_full</code>.',
            'Audit TLS: <code>testssl.sh --jsonfile result.json example.com:443</code> atau <code>sslscan example.com:443</code>.',
            'Cari panel dan file terbuka: <code>ffuf -u https://example.com/FUZZ -w wordlist.txt</code>.',
            'Tandai layanan usang atau berisiko, lalu kirim ke Exploit Hunter Agent.'
          ]
        },
        en: {
          name: 'Custom Scan Skill',
          summary: 'Port, service, and TLS scanning in order from fast to deep.',
          steps: [
            'Take live_hosts.txt from the Recon Lead Agent.',
            'Run <code>naabu -list hosts.txt -top-ports 100 -o naabu_ports.txt</code>.',
            'Detect services: <code>nmap -sV -sC -p $(cat naabu_ports.txt | awk -F: \'{print $2}\' | sort -u | paste -sd,) -iL targets.txt -oA nmap_full</code>.',
            'Audit TLS: <code>testssl.sh --jsonfile result.json example.com:443</code> or <code>sslscan example.com:443</code>.',
            'Find panels and exposed files: <code>ffuf -u https://example.com/FUZZ -w wordlist.txt</code>.',
            'Mark outdated or risky services, then pass them to the Exploit Hunter Agent.'
          ]
        }
      }
    },
    hunter: {
      name: { id: 'Exploit Hunter Agent', en: 'Exploit Hunter Agent' },
      role: { id: 'Vuln Hunter', en: 'Vuln Hunter' },
      skill: {
        id: {
          name: 'Custom Hunt Skill',
          summary: 'Pencarian kerentanan dengan payload referensi dan bukti yang dapat diulang.',
          steps: [
            'Pilih URL dengan parameter: <code>gau example.com --subs | grep "="</code>.',
            'Pindai CVE: <code>nuclei -l urls.txt -t cves/ -severity critical,high -o nuclei_findings.txt -json-export</code>.',
            'Uji XSS: <code>dalfox url "https://example.com/?q=1" --only-poc</code> atau <code>cat urls.txt | dalfox pipe</code>.',
            'Uji SQLi dengan izin: <code>sqlmap -u "https://example.com/page.php?id=1" --batch --level=2 --risk=1</code>.',
            'Ambil payload per kelas dari PayloadsAllTheThings. Jangan ubah data target.',
            'Simpan request dan response asli, lalu kirim temuan ke Validation Agent.'
          ]
        },
        en: {
          name: 'Custom Hunt Skill',
          summary: 'Vulnerability hunting with reference payloads and reproducible evidence.',
          steps: [
            'Pick URLs with parameters: <code>gau example.com --subs | grep "="</code>.',
            'Scan for CVEs: <code>nuclei -l urls.txt -t cves/ -severity critical,high -o nuclei_findings.txt -json-export</code>.',
            'Test XSS: <code>dalfox url "https://example.com/?q=1" --only-poc</code> or <code>cat urls.txt | dalfox pipe</code>.',
            'Test SQLi with permission: <code>sqlmap -u "https://example.com/page.php?id=1" --batch --level=2 --risk=1</code>.',
            'Take payloads per class from PayloadsAllTheThings. Do not change target data.',
            'Save the real request and response, then pass the finding to the Validation Agent.'
          ]
        }
      }
    },
    validator: {
      name: { id: 'Validation Agent', en: 'Validation Agent' },
      role: { id: 'Validator', en: 'Validator' },
      skill: {
        id: {
          name: 'Custom Validation Skill',
          summary: 'Verifikasi temuan oleh pemeriksa berbeda, dengan response code asli.',
          steps: [
            'Baca temuan dan bukti dari Exploit Hunter Agent. Jangan percaya klaim tool.',
            'Ulangi setiap langkah dengan <code>curl</code>. Catat response code asli.',
            'Bandingkan status, ukuran, waktu, header, dan body antara respons normal dan respons uji.',
            'Jalankan 7-Question Gate. Pemeriksa tidak boleh sama dengan penemu.',
            'Beri verdict: <code>confirmed</code>, <code>needs_validation</code>, atau <code>rejected</code>, beserta alasannya.',
            'Kirim temuan confirmed ke Report Writer Agent.'
          ]
        },
        en: {
          name: 'Custom Validation Skill',
          summary: 'Verify findings with a different checker, using real response codes.',
          steps: [
            'Read the finding and evidence from the Exploit Hunter Agent. Do not trust tool claims.',
            'Repeat every step with <code>curl</code>. Record the real response code.',
            'Compare status, size, time, headers, and body between the normal and test response.',
            'Run the 7-Question Gate. The checker must not be the finder.',
            'Give a verdict: <code>confirmed</code>, <code>needs_validation</code>, or <code>rejected</code>, with the reason.',
            'Pass confirmed findings to the Report Writer Agent.'
          ]
        }
      }
    },
    writer: {
      name: { id: 'Report Writer Agent', en: 'Report Writer Agent' },
      role: { id: 'Report Lead', en: 'Report Lead' },
      skill: {
        id: {
          name: 'Custom Report Skill',
          summary: 'Laporan bug bounty dengan format baku dan skor CVSS berbasis bukti.',
          steps: [
            'Isi bagian: Title, Asset, Weakness, CVSS, Summary, Steps to Reproduce, PoC, Impact.',
            'Tulis minimal 3 langkah. Setiap langkah berisi perintah curl dan response code asli.',
            'Hitung CVSS 3.1 atau 4.0 hanya dari bukti. Bila hanya membaca data, Integrity dan Availability = None.',
            'Lampirkan URL kalkulator FIRST CVSS dengan parameternya.',
            'Sensor PII dan token pada bukti. Jangan tulis response code yang seharusnya terjadi.',
            'Jalankan checklist pra-submit, lalu kirim laporan.'
          ]
        },
        en: {
          name: 'Custom Report Skill',
          summary: 'Bug bounty report with the standard format and evidence-based CVSS.',
          steps: [
            'Fill these parts: Title, Asset, Weakness, CVSS, Summary, Steps to Reproduce, PoC, Impact.',
            'Write at least 3 steps. Each step has the curl command and the real response code.',
            'Score CVSS 3.1 or 4.0 from evidence only. If you only read data, Integrity and Availability = None.',
            'Attach the FIRST CVSS calculator URL with its parameters.',
            'Redact PII and tokens in the evidence. Do not write response codes that should happen.',
            'Run the pre-submit checklist, then send the report.'
          ]
        }
      }
    },
    mapper: {
      name: { id: 'Framework Mapper Agent', en: 'Framework Mapper Agent' },
      role: { id: 'Framework Mapper', en: 'Framework Mapper' },
      skill: {
        id: {
          name: 'Custom Mapping Skill',
          summary: 'Petakan temuan ke enam framework dengan ID dan alasan.',
          steps: [
            'Ambil temuan confirmed dan tentukan teknik serangannya.',
            'Petakan ke MITRE ATT&CK v19.1: 15 taktik, tulis ID taktik dan teknik.',
            'Petakan ke NIST CSF 2.0 (6 fungsi) dan MITRE D3FEND v1.4.0 (270 teknik).',
            'Tambahkan NIST AI RMF 1.0 atau MITRE ATLAS 2026.07 bila ada komponen AI.',
            'Tambahkan MITRE F3 v1.1 (8 taktik) bila ada indikasi fraud.',
            'Tulis tabel: temuan, framework, ID, alasan. Kirim ke Report Writer Agent.'
          ]
        },
        en: {
          name: 'Custom Mapping Skill',
          summary: 'Map findings to six frameworks with IDs and reasons.',
          steps: [
            'Take confirmed findings and identify the attack technique.',
            'Map to MITRE ATT&CK v19.1: 15 tactics, write the tactic and technique IDs.',
            'Map to NIST CSF 2.0 (6 functions) and MITRE D3FEND v1.4.0 (270 techniques).',
            'Add NIST AI RMF 1.0 or MITRE ATLAS 2026.07 when an AI component is involved.',
            'Add MITRE F3 v1.1 (8 tactics) when fraud is indicated.',
            'Write a table: finding, framework, ID, reason. Send it to the Report Writer Agent.'
          ]
        }
      }
    }
  };
})();
