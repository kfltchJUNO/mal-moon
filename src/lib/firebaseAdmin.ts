// 서버 전용 Firebase Admin SDK 초기화 (API route, Cloud Function, 시딩 스크립트에서만 import)
// 절대 클라이언트 번들에 포함되면 안 됨
// 인증은 서비스 계정 키 대신 gcloud ADC(Application Default Credentials)를 사용한다.
// 로컬에서는 `gcloud auth application-default login` 으로 생성된
// %APPDATA%\gcloud\application_default_credentials.json 을 자동으로 읽는다.
import { applicationDefault, getApps, initializeApp, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getStorage } from "firebase-admin/storage";

function getAdminApp(): App {
  if (getApps().length > 0) {
    return getApps()[0]!;
  }

  const projectId = process.env.FIREBASE_PROJECT_ID;

  if (!projectId) {
    throw new Error(
      "FIREBASE_PROJECT_ID가 없습니다. .env.local에 추가하세요. " +
        "(인증 정보는 gcloud ADC에서 자동으로 읽으므로 별도 키는 필요 없습니다.)"
    );
  }

  return initializeApp({
    credential: applicationDefault(),
    projectId,
  });
}

// 지연 초기화: Next.js 빌드의 "Collecting page data" 단계는 이 모듈을 정적으로 로드만 하므로,
// 여기서 즉시 credential을 요구하면 .env.local이 비어있을 때 빌드 자체가 깨진다.
// 실제 요청이 들어와 getAdminDb()/getAdminAuth()가 호출되는 시점에만 초기화한다.
let dbInstance: Firestore | undefined;
let authInstance: Auth | undefined;
let bucketInstance: ReturnType<ReturnType<typeof getStorage>["bucket"]> | undefined;

export function getAdminDb(): Firestore {
  if (!dbInstance) {
    dbInstance = getFirestore(getAdminApp());
  }
  return dbInstance;
}

export function getAdminAuth(): Auth {
  if (!authInstance) {
    authInstance = getAuth(getAdminApp());
  }
  return authInstance;
}

// 대규모 확장 3단계: 발음 mp3 업로드용. initializeApp()에 storageBucket을 안 넘겼으므로
// getStorage().bucket()을 인자 없이 부르면 기본값(레거시 {projectId}.appspot.com)으로 잘못
// 해석될 수 있어, 실제 버킷 이름(.env.local의 NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET, 클라이언트
// Firebase 설정과 동일한 값이라 서버에서 재사용해도 안전)을 명시적으로 지정한다.
export function getAdminStorageBucket() {
  if (!bucketInstance) {
    const bucketName = process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET;
    if (!bucketName) {
      throw new Error("NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET가 없습니다. .env.local에 추가하세요.");
    }
    bucketInstance = getStorage(getAdminApp()).bucket(bucketName);
  }
  return bucketInstance;
}
